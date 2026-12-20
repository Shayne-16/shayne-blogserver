---
title: "miwget 第 8 课：统一 HTTP 响应体定界"
description: "miwget lesson 8"
pubDate: "2026-12-20"
tags: ["网络编程","miwget","chatgpt"]
series: "miwget"
---
> Linux（Arch Linux / Ubuntu）+ C++20；前置：第 6 课响应头解析、第 7 课 Chunked Decoder。

## 一、本课目标

- 区分 Content-Length、chunked、close-delimited 三种响应体定界方式。
- 根据响应状态码和响应头选择 framing 模式。
- 将网络输入增量交给响应体解析器。
- 区分“暂时没有更多数据”和“连接 EOF”。
- 检测 Content-Length 或 chunked 响应体被提前截断。

本课实现离线 framing coordinator。收到数据时调用 `feed()`，Socket EOF 时调用 `eof()`。

## 二、三种响应体定界方式

| 方式 | 完成条件 |
|---|---|
| `Content-Length: N` | 恰好收到 N 个 body 字节 |
| `Transfer-Encoding: chunked` | 解析到零长度 chunk 和 trailer 结束空行 |
| close-delimited | 在允许的情况下收到连接 EOF |

### 1. Content-Length

```http
HTTP/1.1 200 OK\r\n
Content-Length: 5\r\n
\r\n
Hello
```

body 必须恰好有 5 个字节。只收到 3 字节就 EOF，属于响应截断。

### 2. Chunked

```http
HTTP/1.1 200 OK\r\n
Transfer-Encoding: chunked\r\n
\r\n
5\r\nHello\r\n
0\r\n
\r\n
```

chunked 不能仅靠 TCP EOF 判断结束，必须解析到终止 chunk 和 trailer 结束空行。

### 3. Close-delimited

某些响应没有 `Content-Length`，也没有 `Transfer-Encoding`，在适用场景下可以用连接关闭作为 body 的结束标记。代价是该连接不能继续用于读取后续响应。

## 三、framing 选择规则

本课采用保守的教学规则：

1. `1xx`、`204`、`304`：无响应体。
2. 同时出现 `Transfer-Encoding` 和 `Content-Length`：拒绝。
3. 有 `Transfer-Encoding`：只接受单一 `chunked`。
4. 否则有 `Content-Length`：按长度定界。
5. 两者都没有：按 close-delimited 处理。

真实 HTTP 还需要考虑 HEAD、CONNECT、多种 transfer coding、字段重复与规范化、代理语义等。本课不是完整 HTTP/1.1 parser。

## 四、EOF 的含义

`recv()` 返回：

- `n > 0`：拿到 n 字节，不代表响应完成。
- `n == 0`：对端有序关闭连接方向，即 TCP EOF。
- `n < 0` 且 `errno == EINTR`：系统调用被信号中断，可重试。
- 其他负值：Socket 读取错误，不是正常 EOF。

EOF 到来时：

- Content-Length：长度未收满就是截断；已经收满则响应早已完成。
- Chunked：没有读到终止 chunk 和 trailer 空行就是截断。
- Close-delimited：EOF 正是结束条件。

## 五、完整可运行代码

保存为 `response_framing.cpp`。这是独立教学程序，包含简化 chunked decoder 与 framing coordinator：

```cpp
#include <charconv>
#include <cstddef>
#include <iostream>
#include <string>
#include <string_view>
#include <system_error>
#include <utility>

class ChunkedBody {
public:
    bool feed(std::string_view input) {
        if (error_) return false;
        if (done_) {
            if (!input.empty()) return fail("extra bytes after chunked body");
            return true;
        }
        pending_.append(input.data(), input.size());
        process();
        return !error_;
    }

    bool done() const { return done_; }
    bool error() const { return error_; }
    const std::string& message() const { return message_; }
    const std::string& body() const { return body_; }

private:
    enum class State { size, data, data_crlf, trailers };
    State state_ = State::size;
    std::string pending_, body_, message_;
    std::size_t remaining_ = 0;
    bool done_ = false, error_ = false;

    bool fail(std::string text) {
        error_ = true;
        message_ = std::move(text);
        return false;
    }

    bool take_line(std::string& out) {
        const auto p = pending_.find("\r\n");
        if (p == std::string::npos) return false;
        out.assign(pending_.data(), p);
        pending_.erase(0, p + 2);
        return true;
    }

    void process() {
        while (!error_ && !done_) {
            if (state_ == State::size) {
                std::string text;
                if (!take_line(text)) return;
                const auto semi = text.find(';');
                const std::string_view digits(
                    text.data(), semi == std::string::npos ? text.size() : semi);
                if (digits.empty()) { fail("empty chunk size"); return; }

                std::size_t n = 0;
                auto [ptr, ec] = std::from_chars(
                    digits.data(), digits.data() + digits.size(), n, 16);
                if (ec != std::errc{} || ptr != digits.data() + digits.size()) {
                    fail("invalid chunk size"); return;
                }
                if (n == 0) state_ = State::trailers;
                else { remaining_ = n; state_ = State::data; }
            } else if (state_ == State::data) {
                if (pending_.empty()) return;
                const auto n = pending_.size() < remaining_
                    ? pending_.size() : remaining_;
                body_.append(pending_.data(), n);
                pending_.erase(0, n);
                remaining_ -= n;
                if (remaining_ == 0) state_ = State::data_crlf;
                else return;
            } else if (state_ == State::data_crlf) {
                if (pending_.size() < 2) return;
                if (pending_.compare(0, 2, "\r\n") != 0) {
                    fail("missing CRLF after chunk data"); return;
                }
                pending_.erase(0, 2);
                state_ = State::size;
            } else if (state_ == State::trailers) {
                std::string text;
                if (!take_line(text)) return;
                if (text.empty()) {
                    done_ = true;
                    if (!pending_.empty()) fail("extra bytes after chunked body");
                    return;
                }
                if (text.find(':') == std::string::npos) {
                    fail("invalid trailer"); return;
                }
            }
        }
    }
};

class ResponseBody {
public:
    enum class Mode { content_length, chunked, close_delimited, no_body };

    static bool create(
        int status,
        bool has_length,
        std::size_t length,
        bool has_transfer,
        std::string_view transfer_value,
        ResponseBody& out,
        std::string& error)
    {
        if ((status >= 100 && status < 200) || status == 204 || status == 304) {
            out.mode_ = Mode::no_body;
            out.complete_ = true;
            return true;
        }

        if (has_length && has_transfer) {
            error = "both Transfer-Encoding and Content-Length present";
            return false;
        }

        if (has_transfer) {
            if (transfer_value != "chunked") {
                error = "unsupported Transfer-Encoding";
                return false;
            }
            out.mode_ = Mode::chunked;
            return true;
        }

        if (has_length) {
            constexpr std::size_t MAX_BODY = 64 * 1024 * 1024;
            if (length > MAX_BODY) {
                error = "Content-Length exceeds configured limit";
                return false;
            }
            out.mode_ = Mode::content_length;
            out.expected_ = length;
            if (length == 0) out.complete_ = true;
            return true;
        }

        out.mode_ = Mode::close_delimited;
        return true;
    }

    bool feed(std::string_view bytes) {
        if (error_) return false;
        if (complete_) {
            if (!bytes.empty()) return fail("bytes after completed body");
            return true;
        }

        if (mode_ == Mode::content_length) {
            if (body_.size() > expected_ ||
                bytes.size() > expected_ - body_.size())
                return fail("received more than Content-Length");
            body_.append(bytes.data(), bytes.size());
            if (body_.size() == expected_) complete_ = true;
        } else if (mode_ == Mode::chunked) {
            if (!chunked_.feed(bytes)) return fail(chunked_.message());
            if (chunked_.done()) complete_ = true;
        } else if (mode_ == Mode::close_delimited) {
            body_.append(bytes.data(), bytes.size());
        }
        return true;
    }

    bool eof() {
        if (error_) return false;
        if (mode_ == Mode::close_delimited) {
            complete_ = true;
            return true;
        }
        if (complete_) return true;
        if (mode_ == Mode::content_length)
            return fail("unexpected EOF before Content-Length completed");
        if (mode_ == Mode::chunked)
            return fail("unexpected EOF before terminal chunk");
        return true;
    }

    bool complete() const { return complete_; }
    bool error() const { return error_; }
    const std::string& message() const { return message_; }
    const std::string& body() const {
        return mode_ == Mode::chunked ? chunked_.body() : body_;
    }

private:
    Mode mode_ = Mode::close_delimited;
    std::size_t expected_ = 0;
    std::string body_, message_;
    ChunkedBody chunked_;
    bool complete_ = false, error_ = false;

    bool fail(std::string text) {
        error_ = true;
        message_ = std::move(text);
        return false;
    }
};

static void show(const char* label, const ResponseBody& r) {
    std::cout << label << ": ";
    if (r.error()) std::cout << "ERROR: " << r.message();
    else if (r.complete()) std::cout << "COMPLETE";
    else std::cout << "INCOMPLETE";
    std::cout << ", body=[" << r.body() << "]\n";
}

int main() {
    std::string error;

    ResponseBody by_length;
    if (!ResponseBody::create(200, true, 5, false, "",
                              by_length, error)) {
        std::cerr << error << '\n';
        return 1;
    }
    by_length.feed("he");
    by_length.feed("llo");
    show("Content-Length", by_length);

    ResponseBody chunked;
    if (!ResponseBody::create(200, false, 0, true, "chunked",
                              chunked, error)) {
        std::cerr << error << '\n';
        return 1;
    }
    const std::string encoded = "5\r\nhello\r\n0\r\n\r\n";
    for (std::size_t i = 0; i < encoded.size(); i += 3)
        chunked.feed(std::string_view(encoded).substr(i, 3));
    show("chunked", chunked);

    ResponseBody close_body;
    ResponseBody::create(200, false, 0, false, "", close_body, error);
    close_body.feed("close body");
    show("close-delimited before EOF", close_body);
    close_body.eof();
    show("close-delimited after EOF", close_body);

    ResponseBody ambiguous;
    error.clear();
    if (!ResponseBody::create(200, true, 5, true, "chunked",
                              ambiguous, error))
        std::cout << "ambiguous framing: ERROR: " << error << '\n';

    ResponseBody truncated;
    ResponseBody::create(200, true, 5, false, "", truncated, error);
    truncated.feed("abc");
    truncated.eof();
    show("truncated Content-Length", truncated);
}
```

## 六、编译与运行

```bash
g++ -std=c++20 -Wall -Wextra -Wpedantic -O2 \
    response_framing.cpp -o response_framing
./response_framing
```

预期输出：

```text
Content-Length: COMPLETE, body=[hello]
chunked: COMPLETE, body=[hello]
close-delimited before EOF: INCOMPLETE, body=[close body]
close-delimited after EOF: COMPLETE, body=[close body]
ambiguous framing: ERROR: both Transfer-Encoding and Content-Length present
truncated Content-Length: ERROR: unexpected EOF before Content-Length completed
```

## 七、如何接入真实 Socket

读取循环的结构如下（示意代码，不是独立可编译程序）：

```cpp
char buffer[4096];

for (;;) {
    ssize_t n = recv(fd, buffer, sizeof(buffer), 0);

    if (n > 0) {
        if (!response.feed(std::string_view(
                buffer, static_cast<std::size_t>(n)))) {
            // HTTP framing / decoding error
            break;
        }
        if (response.complete()) break;
        continue;
    }

    if (n == 0) {
        response.eof();
        break;
    }

    if (errno == EINTR) continue;

    // 其他 Socket 错误，不要当作 EOF。
    break;
}
```

正式整合时还要加入 `<cerrno>`、`<sys/socket.h>`、超时、错误传播和响应头解析。

## 八、实验任务

1. Content-Length：将 `feed("he")`、`feed("llo")` 改成逐字节输入。
2. Chunked：把输入步长从 3 改成 1、2、7。
3. 截断：声明长度 5，只输入 `abc`，再调用 `eof()`，必须报错。
4. Close-delimited：比较 EOF 前后的 `complete()`。
5. 无响应体：把状态码改为 204，确认创建后立即 complete。

## 九、验收标准

- [ ] 能区分三种 framing。
- [ ] 能解释 `recv() == 0` 与 `recv() < 0` 的区别。
- [ ] Content-Length 未收满时 EOF 会失败。
- [ ] Chunked 未读到终止块时 EOF 会失败。
- [ ] Close-delimited 在 EOF 时完成。
- [ ] TE 与 CL 同时出现时按本课策略拒绝。
- [ ] 能解释为什么不能把每次 recv 当成一条 HTTP 消息。

## 十、思考题

1. 为什么 Content-Length 收满后不需要等 TCP EOF？
2. 为什么 chunked 不能仅靠 EOF 判断完成？
3. close-delimited 连接一直不关闭会怎样？客户端需要什么机制？
4. 为什么其他 recv 错误不能当作 EOF？
5. 支持 keep-alive 时，一条响应完成后可能还剩下什么数据？解析器接口应如何设计？

## 十一、技术边界与下一步

本课代码是教学用 framing coordinator，不是完整 HTTP/1.1 parser：

- 简化处理状态码，未处理 HEAD、CONNECT、informational response 后继续读取 final response 等语义。
- transfer-encoding 只支持单一 `chunked`。
- 响应头解析不在本课代码中。
- 未实现完整的重复 Content-Length 规范化、字段语法验证、代理语义和连接复用。
- 未实现 TLS、重定向、超时、文件写入和下载进度。

下一步应把响应头 parser、framing coordinator 和 Socket 读取循环接起来，先完成只支持本地 HTTP、`Connection: close` 的最小文件下载器。

**核心结论：TCP EOF 是传输层事件；它是否意味着 HTTP 响应完成，取决于当前响应采用的 framing 规则。**
