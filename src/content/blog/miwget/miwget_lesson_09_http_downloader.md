---
title: "miwget 第 9 课：把 HTTP 接入真实 Socket——实现最小文件下载器"
description: "miwget lesson 9"
pubDate: "2026-12-21"
tags: ["网络编程","miwget","chatgpt"]
series: "miwget"
---
HTTP 下载器开发阶段
一、本课目标
前面我们已经学习了：
- TCP 连接与三次握手。
- Socket 基本操作。
- send() 和 recv()。
- DNS 域名解析。
- HTTP 请求与响应。
- HTTP 响应头解析。
- Content-Length、Chunked 和 EOF 定界。
本课将这些知识组合起来，实现一个最小 HTTP 下载器。

最终实现：
./miwget 127.0.0.1 8080 /sample.txt downloaded.txt


让程序通过 TCP 连接服务器，发送 HTTP GET 请求，接收响应，并将文件保存到本地。

本课暂时不支持 HTTPS、重定向、代理和 Chunked 响应。这些功能会逐步加入。
二、整体架构
命令行参数
    |
    v
getaddrinfo()
    |
    v
socket()
    |
    v
connect()
    |
    v
send_all()
    |
    v
发送 HTTP GET
    |
    v
recv() 循环
    |
    v
解析 HTTP 响应头
    |
    v
判断响应体长度
    |
    v
写入本地文件


这里有一个重要的设计原则：

TCP 负责传输字节，HTTP 负责解释这些字节，文件模块负责保存数据。

不要将这三种职责混在一起。
三、完整 C++20 源码
保存为 miwget.cpp：
```cpp
#include <algorithm>
#include <cerrno>
#include <charconv>
#include <cstring>
#include <fstream>
#include <iostream>
#include <string>
#include <string_view>

#include <netdb.h>
#include <sys/socket.h>
#include <unistd.h>

constexpr std::size_t MAX_HEADER = 64 * 1024;
constexpr std::size_t MAX_BODY = 128 * 1024 * 1024;

struct Head {
    int status = 0;
    bool has_length = false;
    std::size_t length = 0;
    bool has_transfer_encoding = false;
};

std::string lower(std::string s) {
    for (char& c : s)
        if (c >= 'A' && c <= 'Z')
            c += 'a' - 'A';
    return s;
}

std::string_view trim(std::string_view s) {
    while (!s.empty() && (s.front() == ' ' || s.front() == '\t'))
        s.remove_prefix(1);

    while (!s.empty() && (s.back() == ' ' || s.back() == '\t'))
        s.remove_suffix(1);

    return s;
}

bool parse_head(
    std::string_view block,
    Head& h,
    std::string& error
) {
    auto end = block.find("\r\n");

    if (end == block.npos) {
        error = "bad status line";
        return false;
    }

    auto line = block.substr(0, end);
    auto sp = line.find(' ');

    if (sp == line.npos || line.size() < sp + 4) {
        error = "bad status line";
        return false;
    }

    auto code = line.substr(sp + 1, 3);

    if (code[0] < '0' || code[0] > '9' ||
        code[1] < '0' || code[1] > '9' ||
        code[2] < '0' || code[2] > '9') {
        error = "bad status code";
        return false;
    }

    h.status =
        (code[0] - '0') * 100 +
        (code[1] - '0') * 10 +
        (code[2] - '0');

    std::size_t pos = end + 2;

    while (pos < block.size()) {
        end = block.find("\r\n", pos);

        if (end == block.npos) {
            error = "bad header line";
            return false;
        }

        auto field = block.substr(pos, end - pos);
        pos = end + 2;

        if (field.empty())
            break;

        auto colon = field.find(':');

        if (colon == field.npos || colon == 0) {
            error = "bad header field";
            return false;
        }

        auto name = lower(
            std::string(trim(field.substr(0, colon)))
        );

        auto value = trim(field.substr(colon + 1));

        if (name == "content-length") {
            if (h.has_length) {
                error = "duplicate Content-Length rejected";
                return false;
            }

            auto [ptr, ec] = std::from_chars(
                value.data(),
                value.data() + value.size(),
                h.length
            );

            if (value.empty() ||
                ec != std::errc{} ||
                ptr != value.data() + value.size()) {
                error = "invalid Content-Length";
                return false;
            }

            if (h.length > MAX_BODY) {
                error = "body too large";
                return false;
            }

            h.has_length = true;
        }
        else if (name == "transfer-encoding") {
            h.has_transfer_encoding = true;
        }
    }

    return true;
}

bool send_all(
    int fd,
    std::string_view s,
    std::string& error
) {
    std::size_t done = 0;

    while (done < s.size()) {
        ssize_t n = send(
            fd,
            s.data() + done,
            s.size() - done,
            MSG_NOSIGNAL
        );

        if (n > 0) {
            done += static_cast<std::size_t>(n);
        }
        else if (n < 0 && errno == EINTR) {
            continue;
        }
        else {
            error = n == 0
                ? "send made no progress"
                : std::strerror(errno);

            return false;
        }
    }

    return true;
}

int connect_to(
    const std::string& host,
    const std::string& port,
    std::string& error
) {
    addrinfo hints{};

    hints.ai_family = AF_UNSPEC;
    hints.ai_socktype = SOCK_STREAM;

    addrinfo* list = nullptr;

    int rc = getaddrinfo(
        host.c_str(),
        port.c_str(),
        &hints,
        &list
    );

    if (rc) {
        error = gai_strerror(rc);
        return -1;
    }

    int fd = -1;

    for (auto* p = list; p; p = p->ai_next) {
        fd = socket(
            p->ai_family,
            p->ai_socktype,
            p->ai_protocol
        );

        if (fd < 0)
            continue;

        if (connect(fd, p->ai_addr, p->ai_addrlen) == 0)
            break;

        close(fd);
        fd = -1;
    }

    freeaddrinfo(list);

    if (fd < 0 && error.empty())
        error = std::strerror(errno);

    return fd;
}

int main(int argc, char** argv) {
    if (argc != 5) {
        std::cerr
            << "Usage: "
            << argv[0]
            << " HOST PORT PATH OUTPUT\n";

        return 2;
    }

    std::string host = argv[1];
    std::string port = argv[2];
    std::string path = argv[3];
    std::string output = argv[4];
    std::string error;

    if (path.empty() || path[0] != '/') {
        std::cerr << "PATH must start with /\n";
        return 2;
    }

    int fd = connect_to(host, port, error);

    if (fd < 0) {
        std::cerr << "connect: " << error << '\n';
        return 1;
    }

    std::string request =
        "GET " + path + " HTTP/1.1\r\n"
        "Host: " + host + "\r\n"
        "Connection: close\r\n"
        "User-Agent: miwget/0.1\r\n"
        "\r\n";

    if (!send_all(fd, request, error)) {
        std::cerr << "send: " << error << '\n';
        close(fd);
        return 1;
    }

    std::ofstream out(output, std::ios::binary);

    if (!out) {
        std::cerr << "cannot open output file\n";
        close(fd);
        return 1;
    }

    std::string pending;

    Head head;

    bool parsed = false;
    bool complete = false;

    std::size_t written = 0;

    char buf[8192];

    while (!complete && error.empty()) {
        ssize_t n = recv(fd, buf, sizeof(buf), 0);

        if (n > 0) {
            pending.append(buf, static_cast<std::size_t>(n));

            if (!parsed) {
                auto split = pending.find("\r\n\r\n");

                if (split == std::string::npos) {
                    if (pending.size() > MAX_HEADER)
                        error = "headers too large";

                    continue;
                }

                if (split + 4 > MAX_HEADER) {
                    error = "headers too large";
                    break;
                }

                if (!parse_head(
                    std::string_view(pending).substr(0, split + 4),
                    head,
                    error
                )) {
                    break;
                }

                if (head.status < 200 || head.status >= 300) {
                    error =
                        "server returned HTTP status " +
                        std::to_string(head.status);

                    break;
                }

                if (head.has_transfer_encoding) {
                    error =
                        "Transfer-Encoding is not supported yet";

                    break;
                }

                pending.erase(0, split + 4);
                parsed = true;

                if (head.has_length && head.length == 0)
                    complete = true;
            }

            if (parsed && !pending.empty()) {
                std::size_t count = pending.size();

                if (head.has_length) {
                    std::size_t remaining =
                        head.length - written;

                    count = std::min(count, remaining);

                    if (pending.size() > count) {
                        error = "bytes beyond Content-Length";
                        break;
                    }
                }

                if (count > MAX_BODY - written) {
                    error = "body too large";
                    break;
                }

                out.write(
                    pending.data(),
                    static_cast<std::streamsize>(count)
                );

                if (!out) {
                    error = "file write failed";
                    break;
                }

                written += count;
                pending.clear();

                if (head.has_length &&
                    written == head.length) {
                    complete = true;
                }
            }
        }
        else if (n == 0) {
            if (!parsed) {
                error = "EOF before complete response headers";
            }
            else if (head.has_length &&
                     written != head.length) {
                error =
                    "unexpected EOF: body shorter than Content-Length";
            }
            else {
                complete = true;
            }
        }
        else if (errno == EINTR) {
            continue;
        }
        else {
            error = std::string("recv: ") +
                    std::strerror(errno);
        }
    }

    close(fd);
    out.close();

    if (!error.empty()) {
        std::cerr << "download failed: " << error << '\n';
        return 1;
    }

    std::cout
        << "Downloaded "
        << written
        << " bytes to "
        << output
        << '\n';
}
```
四、搭建本地 HTTP 测试服务器
我们不急着连接公网服务器，先在本机搭建一个测试环境。

这样可以排除 DNS、网络波动和远程服务器限制等干扰。

保存为 server.py：
```py
from http.server import BaseHTTPRequestHandler, HTTPServerfrom pathlib import Pathclass Handler(BaseHTTPRequestHandler):    protocol_version = "HTTP/1.1"    def do_GET(self):        name = self.path.lstrip("/")        if not name or "/" in name or ".." in name:            self.send_error(404)            return        p = Path(__file__).parent / name        if not p.is_file():            self.send_error(404)            return        data = p.read_bytes()        self.send_response(200)        self.send_header(            "Content-Type",            "application/octet-stream"        )        self.send_header(            "Content-Length",            str(len(data))        )        self.send_header("Connection", "close")        self.end_headers()        self.wfile.write(data)
```

创建测试文件：
```bash
printf 'miwget lesson 9\nHTTP download test\n' > sample.txt
```

启动服务器：
```bash
python3 server.py
```

预期：
Serving on http://127.0.0.1:8080


五、编译与运行
另开一个终端：
```bash
g++ -std=c++20 -Wall -Wextra -Wpedantic -O2 \
    miwget.cpp -o miwget
```

运行：
```bash
./miwget 127.0.0.1 8080 /sample.txt downloaded.txt
```

成功时会输出类似：
Downloaded 36 bytes to downloaded.txt


检查文件：
```bash
cmp sample.txt downloaded.txt
```

如果没有任何输出，说明两个文件逐字节一致。

还可以检查 SHA-256：
```bash
sha256sum sample.txt downloaded.txt
```

两个哈希值应该相同。
六、实验任务
这部分不要跳过。我们需要通过实验验证程序确实理解了网络传输，而不只是碰巧下载成功。
实验 1：观察 HTTP 请求和响应
使用 curl：
```bash
curl -v \
    http://127.0.0.1:8080/sample.txt \
    -o /tmp/curl-sample.txt
```

观察：
- HTTP 请求行。
- Host 字段。
- Connection 字段。
- 服务器返回的 Content-Length。
思考：我们的 C++ 程序构造的请求和 curl 构造的请求有什么不同？
实验 2：下载二进制文件
生成一个包含任意字节的文件：
```bash
python3 - <<'PY'
from pathlib import Path

Path("binary.bin").write_bytes(
    bytes(range(256)) * 100
)
PY
```

下载：
```bash
./miwget 127.0.0.1 8080 \
    /binary.bin binary-downloaded.bin
```

比较：
```bash
cmp binary.bin binary-downloaded.bin
```

必须逐字节一致。
实验 3：下载大文件
生成 8 MiB 测试文件：
```bash
dd if=/dev/urandom \
    of=large.bin \
    bs=1M count=8
```

下载：
```bash
./miwget 127.0.0.1 8080 \
    /large.bin large-downloaded.bin
```

比较：
```bash
cmp large.bin large-downloaded.bin
```

然后观察系统调用：
```bash
strace -e trace=network \
    ./miwget 127.0.0.1 8080 \
    /large.bin /tmp/out.bin
```

重点观察 recvfrom() 或相关网络系统调用。

你应该能看到：一个 HTTP body 可以经过多次接收才完整到达。
实验 4：验证 Content-Length 截断检测
修改测试服务器，让它：
1. 声明 Content-Length: 100。
2. 实际只发送 20 字节。
3. 关闭连接。
客户端应该报告：
unexpected EOF: body shorter than Content-Length


不能把不完整文件当成下载成功。
实验 5：验证 Chunked 响应被拒绝
让服务器返回：
HTTP/1.1 200 OK
Transfer-Encoding: chunked

5
hello
0


当前版本应该明确提示：
Transfer-Encoding is not supported yet


不能直接把 chunk size 和 framing 数据写进文件。
七、验收标准
完成后检查：
- [ ] 能解释 getaddrinfo()、socket()、connect() 的职责。
- [ ] 能解释为什么 send_all() 需要循环。
- [ ] 理解 TCP 不保留 HTTP 消息边界。
- [ ] 能从本地服务器下载普通文本文件。
- [ ] 能下载并校验二进制文件。
- [ ] 能处理多次 recv() 才接收完整的响应体。
- [ ] Content-Length 不足时能够识别截断。
- [ ] 能正确拒绝当前尚未支持的 Chunked 响应。
- [ ] 文件写入失败不会被报告为下载成功。
八、思考题
请尝试自己回答：
1. 为什么 recv() 返回正数不代表 HTTP 响应已经完成？
2. 如果 Content-Length 是 1000，而第一次 recv() 在响应头后还带来了 200 字节 body，那么还需要接收多少字节？
3. close-delimited 响应为什么无法区分服务器正常关闭与网络中途断开？
4. 为什么 Chunked 响应不能直接写入文件？
5. 如果 Content-Length 已经收满，为什么可以停止读取？如果使用 HTTP Keep-Alive，又需要考虑什么？
6. HTTPS 是否要求重写 HTTP parser？TLS 应该放在哪一层？
九、本课的技术边界
当前程序是教学用下载器，还不是完整的 wget。
功能	当前状态
TCP Socket	支持
DNS 解析	支持
HTTP GET	支持
Content-Length	支持
EOF 定界	支持
Chunked	暂不支持
HTTP 重定向	暂不支持
HTTPS / TLS	暂不支持
断点续传	暂不支持
超时控制	暂不支持
还有一些需要后续完善的工程问题，例如临时文件与原子重命名、HTTP 状态语义、连接超时等。
十、下一课预告
第 10 课：将 Chunked Decoder 集成到真实网络下载器。

我们会重点解决：
1. 如何从 Socket 接收的数据中提取 Chunked 编码。
2. 如何处理不完整的 Chunk。
3. 如何处理多个 Chunk 连续到达。
4. 如何正确识别最后一个 Chunk。
5. 如何将解码后的数据写入文件。
最终希望形成这样的架构：
```sh
TCP Socket
    |
    v
HTTP Response Parser
    |
    v
Body Decoder
    |
    +---- Content-Length Decoder
    |
    +---- Chunked Decoder
    |
    +---- EOF Decoder
    |
    v
File Writer
```

一个小建议： 先不要急着增加功能。请先亲自运行第 9 课的代码，完成实验 1～3。尤其是大文件下载实验，它能帮助你真正理解 TCP 字节流与 HTTP 消息之间的关系。
