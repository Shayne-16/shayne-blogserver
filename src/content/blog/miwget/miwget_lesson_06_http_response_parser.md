---
title: "miwget 第 6 课：HTTP 响应解析------从 TCP 字节流到 HTTP 消息"
description: "miwget lesson 6"
pubDate: "2026-12-20"
tags: ["网络编程","miwget","chatgpt"]
series: "miwget"
---
> 环境：Linux / Ubuntu、C++20\
> 主题：HTTP/1.1 响应结构、Content-Length、响应头解析、按长度接收响应体\
> 前置知识：TCP、Socket、`getaddrinfo()`、`connect()`、`send_all()`、`recv()`、`EINTR`

## 一、本课目标

完成本课后，应该能够：

1.  解释 TCP 字节流与 HTTP 消息边界的区别。
2.  识别 HTTP 状态行、响应头、响应体。
3.  理解 `\r\n\r\n` 的作用。
4.  解析 `Content-Length`，并按字节数读取完整响应体。
5.  处理响应体提前 EOF 的情况。
6.  识别暂不支持的 `Transfer-Encoding: chunked`。

本课只实现带有 `Content-Length` 的普通响应。Chunked
解码、重定向、无长度响应等留到后续课程。

## 二、TCP 字节流与 HTTP 消息边界

TCP 提供可靠、有序的字节流，但不保留应用层消息边界。

例如服务器发送：

``` text
HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nHello
```

客户端可能分多次收到：

``` text
recv() #1: HTTP/1.1 200
recv() #2:  OK\r\nContent-L
recv() #3: ength: 5\r\n\r\nHello
```

也可能一次收到全部内容。因此：

-   一次 `send()` 不对应一次 `recv()`。
-   一次 `recv()` 不对应一个完整 HTTP 响应。
-   不能通过 `recv()` 的调用次数判断 HTTP 消息是否结束。

## 三、HTTP/1.1 响应结构

一个普通响应由以下部分组成：

``` http
HTTP/1.1 200 OK\r\n
Content-Type: text/plain\r\n
Content-Length: 13\r\n
Connection: close\r\n
\r\n
Hello World!
```

### 1. 状态行（Status Line）

``` http
HTTP/1.1 200 OK
```

包含 HTTP 版本、状态码和原因短语。

常见状态码：

  状态码   含义
  -------- ----------------
  200      请求成功
  301      永久重定向
  302      临时重定向
  400      请求错误
  403      禁止访问
  404      资源不存在
  500      服务器内部错误

状态码不意味着响应体一定存在，例如 `204 No Content` 没有响应体。

### 2. 响应头（Response Headers）

字段基本形式为：

``` text
字段名: 字段值
```

例如：

``` http
Content-Type: text/plain
Content-Length: 13
Connection: close
```

HTTP 字段名大小写不敏感。`Content-Length`
表示响应体的字节数，而不是字符数。UTF-8 中文字符通常占多个字节。

### 3. 响应头结束标记

``` text
\r\n\r\n
```

即两个连续 CRLF，标记响应头与响应体之间的边界。

### 4. 响应消息定界方式

  方式                         结束条件
  ---------------------------- -----------------------------------------
  Content-Length               已收到指定数量的响应体字节
  Transfer-Encoding: chunked   解码到零长度终止块及其结束部分
  Connection close             在允许 close-delimited 的响应中收到 EOF

若响应同时包含 `Transfer-Encoding` 和 `Content-Length`，消息定界由
Transfer-Encoding
优先；这种组合可能造成安全问题。本课为保持范围清晰，直接拒绝带
Transfer-Encoding 的响应。

## 四、先运行本地 HTTP 测试服务器

创建 `server.py`：

``` python
from http.server import BaseHTTPRequestHandler, HTTPServer


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        body = b"Hello from miwget!\\n"

        self.send_response(200)
        self.send_header(
            "Content-Type",
            "text/plain; charset=utf-8"
        )
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.end_headers()

        self.wfile.write(body)
        self.close_connection = True

    def log_message(self, format, *args):
        pass


server = HTTPServer(("127.0.0.1", 8080), Handler)
print("HTTP test server: http://127.0.0.1:8080")
server.serve_forever()
```

启动：

``` bash
python3 server.py
```

保持这个终端运行，再打开另一个终端运行客户端。

## 五、先独立理解响应头解析

核心步骤：

1.  找到状态行末尾的 CRLF。
2.  逐行解析响应头。
3.  找到冒号，分离字段名和值。
4.  将字段名转成小写，以便大小写不敏感比较。
5.  对 `Content-Length` 使用 `std::from_chars()` 转换为整数。
6.  检查重复字段、非法数值和资源上限。

`std::from_chars()`
不需要创建临时字符串，并且可以检查转换是否完整、是否溢出。

## 六、完整可运行客户端

创建 `http_client.cpp`：

``` cpp
#include <algorithm>
#include <charconv>
#include <cctype>
#include <cerrno>
#include <cstring>
#include <iostream>
#include <string>
#include <string_view>
#include <system_error>

#include <netdb.h>
#include <sys/socket.h>
#include <unistd.h>

struct ResponseHead
{
    std::string status_line;
    size_t content_length = 0;
};

bool send_all(int fd, std::string_view data)
{
    size_t total_sent = 0;

    while (total_sent < data.size())
    {
        ssize_t n = send(
            fd,
            data.data() + total_sent,
            data.size() - total_sent,
            MSG_NOSIGNAL
        );

        if (n > 0)
        {
            total_sent += static_cast<size_t>(n);
            continue;
        }

        if (n == -1 && errno == EINTR)
            continue;

        if (n == 0)
        {
            std::cerr << "send made no progress\\n";
            return false;
        }

        const int error = errno;
        std::cerr << "send: " << std::strerror(error) << '\\n';
        return false;
    }

    return true;
}

std::string_view trim(std::string_view value)
{
    while (!value.empty() &&
           (value.front() == ' ' || value.front() == '\\t'))
        value.remove_prefix(1);

    while (!value.empty() &&
           (value.back() == ' ' || value.back() == '\\t'))
        value.remove_suffix(1);

    return value;
}

std::string lowercase(std::string_view value)
{
    std::string result(value);

    for (char& c : result)
    {
        c = static_cast<char>(
            std::tolower(static_cast<unsigned char>(c))
        );
    }

    return result;
}

bool parse_response_head(
    std::string_view raw,
    ResponseHead& out,
    std::string& error
)
{
    size_t first_end = raw.find("\\r\\n");

    if (first_end == std::string_view::npos)
    {
        error = "Missing status line";
        return false;
    }

    out.status_line = std::string(raw.substr(0, first_end));

    if (out.status_line.rfind("HTTP/", 0) != 0)
    {
        error = "Invalid HTTP status line";
        return false;
    }

    bool found_content_length = false;
    size_t pos = first_end + 2;

    while (pos < raw.size())
    {
        size_t end = raw.find("\\r\\n", pos);

        if (end == std::string_view::npos)
            end = raw.size();

        std::string_view line = raw.substr(pos, end - pos);
        size_t colon = line.find(':');

        if (colon == std::string_view::npos || colon == 0)
        {
            error = "Invalid HTTP header";
            return false;
        }

        std::string name = lowercase(line.substr(0, colon));
        std::string_view value = trim(line.substr(colon + 1));

        if (name == "transfer-encoding")
        {
            error = "Transfer-Encoding not supported yet";
            return false;
        }

        if (name == "content-length")
        {
            if (found_content_length)
            {
                error = "Duplicate Content-Length";
                return false;
            }

            size_t length = 0;

            auto [ptr, ec] = std::from_chars(
                value.data(),
                value.data() + value.size(),
                length
            );

            if (ec != std::errc{} ||
                ptr != value.data() + value.size())
            {
                error = "Invalid Content-Length";
                return false;
            }

            if (length > 64 * 1024 * 1024)
            {
                error = "Response too large";
                return false;
            }

            out.content_length = length;
            found_content_length = true;
        }

        if (end == raw.size())
            break;

        pos = end + 2;
    }

    if (!found_content_length)
    {
        error = "Content-Length not found";
        return false;
    }

    return true;
}

int connect_to(const char* hostname, const char* service)
{
    addrinfo hints{};

    hints.ai_family = AF_UNSPEC;
    hints.ai_socktype = SOCK_STREAM;
    hints.ai_protocol = IPPROTO_TCP;

    addrinfo* results = nullptr;

    int rc = getaddrinfo(hostname, service, &hints, &results);

    if (rc != 0)
    {
        std::cerr << "getaddrinfo: " << gai_strerror(rc) << '\\n';
        return -1;
    }

    int fd = -1;
    int last_error = 0;

    for (addrinfo* p = results; p != nullptr; p = p->ai_next)
    {
        int candidate = socket(
            p->ai_family,
            p->ai_socktype,
            p->ai_protocol
        );

        if (candidate == -1)
        {
            last_error = errno;
            continue;
        }

        if (connect(candidate, p->ai_addr, p->ai_addrlen) == 0)
        {
            fd = candidate;
            break;
        }

        last_error = errno;
        close(candidate);
    }

    freeaddrinfo(results);

    if (fd == -1)
    {
        if (last_error != 0)
            std::cerr << "connect: " << std::strerror(last_error) << '\\n';
        else
            std::cerr << "No usable address\\n";
    }

    return fd;
}

bool receive_response(int fd)
{
    constexpr size_t MAX_HEADER_SIZE = 64 * 1024;

    std::string received;
    char buffer[4096];

    // 1. 先接收完整响应头。
    size_t header_end = std::string::npos;

    while ((header_end = received.find("\\r\\n\\r\\n"))
           == std::string::npos)
    {
        if (received.size() >= MAX_HEADER_SIZE)
        {
            std::cerr << "HTTP headers too large\\n";
            return false;
        }

        size_t room = MAX_HEADER_SIZE - received.size();

        ssize_t n = recv(
            fd,
            buffer,
            std::min(sizeof(buffer), room),
            0
        );

        if (n > 0)
        {
            received.append(buffer, static_cast<size_t>(n));
            continue;
        }

        if (n == 0)
        {
            std::cerr << "EOF before headers completed\\n";
            return false;
        }

        if (errno == EINTR)
            continue;

        const int error = errno;
        std::cerr << "recv: " << std::strerror(error) << '\\n';
        return false;
    }

    // 2. 提取并解析响应头。
    std::string_view raw_head(received.data(), header_end);

    ResponseHead head;
    std::string error;

    if (!parse_response_head(raw_head, head, error))
    {
        std::cerr << "HTTP parse error: " << error << '\\n';
        return false;
    }

    // 3. recv() 可能已经把部分响应体一起读进来。
    std::string body = received.substr(header_end + 4);

    if (body.size() > head.content_length)
    {
        std::cerr << "Received unexpected extra bytes\\n";
        return false;
    }

    // 4. 按 Content-Length 接收剩余字节。
    while (body.size() < head.content_length)
    {
        size_t remaining = head.content_length - body.size();

        ssize_t n = recv(
            fd,
            buffer,
            std::min(sizeof(buffer), remaining),
            0
        );

        if (n > 0)
        {
            body.append(buffer, static_cast<size_t>(n));
            continue;
        }

        if (n == 0)
        {
            std::cerr
                << "Unexpected EOF: response body incomplete\\n";
            return false;
        }

        if (errno == EINTR)
            continue;

        const int error_code = errno;
        std::cerr << "recv: " << std::strerror(error_code) << '\\n';
        return false;
    }

    // 5. 输出解析结果。
    std::cout << "Status: " << head.status_line << '\\n';
    std::cout << "Content-Length: " << head.content_length << '\\n';
    std::cout << "\\nResponse Body:\\n";

    std::cout.write(
        body.data(),
        static_cast<std::streamsize>(body.size())
    );

    if (body.empty() || body.back() != '\\n')
        std::cout << '\\n';

    return true;
}

int main()
{
    const char* hostname = "127.0.0.1";
    const char* service = "8080";

    int fd = connect_to(hostname, service);

    if (fd == -1)
        return 1;

    const std::string request =
        "GET / HTTP/1.1\\r\\n"
        "Host: 127.0.0.1:8080\\r\\n"
        "Connection: close\\r\\n"
        "\\r\\n";

    if (!send_all(fd, request))
    {
        close(fd);
        return 1;
    }

    bool success = receive_response(fd);
    close(fd);

    return success ? 0 : 1;
}
```

## 七、编译与运行

``` bash
g++ -std=c++20 \
    -Wall -Wextra -Wpedantic \
    -O2 \
    http_client.cpp \
    -o http_client
```

运行：

``` bash
./http_client
```

预期输出：

``` text
Status: HTTP/1.1 200 OK
Content-Length: 19

Response Body:
Hello from miwget!
```

## 八、实验任务

### 实验 A：测试大响应体

将 Python 服务器中的：

``` python
body = b"Hello from miwget!\\n"
```

改成：

``` python
body = b"A" * 10000
```

观察客户端是否能完整接收。

思考：为什么 10000 字节可能需要多次 `recv()`？

### 实验 B：制造错误 Content-Length

将服务器的 Content-Length 改成实际长度加 5：

``` python
self.send_header(
    "Content-Length",
    str(len(body) + 5)
)
```

预期客户端报告：

``` text
Unexpected EOF: response body incomplete
```

这说明 TCP 正常关闭不代表 HTTP 响应一定完整。

### 实验 C：制造 Chunked Response

将服务器响应改为：

``` python
self.send_response(200)
self.send_header("Transfer-Encoding", "chunked")
self.send_header("Connection", "close")
self.end_headers()

self.wfile.write(
    b"5\\r\\nHello\\r\\n"
    b"0\\r\\n\\r\\n"
)

self.close_connection = True
```

预期客户端报告：

``` text
HTTP parse error: Transfer-Encoding not supported yet
```

这是本课有意设置的功能边界，不是意外故障。

### 实验 D：使用 curl 对照

``` bash
curl -v http://127.0.0.1:8080/
```

观察 curl 输出的响应头，并与自己实现的客户端进行比较。

## 九、验收标准

-   [ ] 能解释 HTTP 状态行、响应头和响应体。
-   [ ] 能解释 CRLF 与 CRLFCRLF 的作用。
-   [ ] 能解释 Content-Length 为什么表示字节数。
-   [ ] 能解释 TCP recv() 不保证一次读取完整 HTTP 响应。
-   [ ] 能独立实现响应头解析函数。
-   [ ] 能按 Content-Length 读取完整响应体。
-   [ ] 能检测响应体提前 EOF。
-   [ ] 能识别并拒绝暂不支持的 Transfer-Encoding。

## 十、思考题

1.  为什么先找到 `\\r\\n\\r\\n` 再解析 Content-Length？能否直接在整个
    TCP 缓冲区搜索这个字段？
2.  若 Content-Length 是 100，先后收到 40 字节和 30
    字节，客户端应该如何处理？
3.  响应同时包含 Transfer-Encoding 和 Content-Length
    时应该如何定界？为什么这种组合可能带来安全问题？
4.  为什么一次 `recv()` 返回正数不能证明 HTTP 响应体已经完整？
5.  为什么要限制最大响应头和响应体大小？远程服务器声明一个极大的
    Content-Length 会造成什么风险？

## 十一、技术边界与后续改进

这份代码是教学用的最小实现，不是完整、通用的 HTTP/1.1
解析器。它暂不处理：

-   `Transfer-Encoding: chunked`。
-   没有 Content-Length 的 close-delimited 响应。
-   HEAD、1xx、204、304 等无响应体或特殊定界语义。
-   多个或复杂的 Content-Length 规范化规则。
-   100 Continue、代理响应、重定向。
-   更完整的 HTTP 语法验证与超时控制。

后续应将响应头解析、消息定界和响应体读取拆分为独立模块，避免所有逻辑堆在
`main.cpp`。

## 十二、下一课预告：Chunked Transfer Encoding

下一课实现独立的 `ChunkedDecoder`，处理：

1.  十六进制 Chunk Size。
2.  Chunk Data。
3.  数据块后的 CRLF。
4.  零长度终止块。
5.  Trailer Headers。
6.  Chunk 数据跨多次 `recv()` 到达的情况。

**本课核心结论：TCP 传输字节流；HTTP 层必须依据协议规则确定消息边界。**
