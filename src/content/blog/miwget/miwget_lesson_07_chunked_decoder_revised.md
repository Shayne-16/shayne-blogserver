---
title: "miwget 第 7 课：HTTP/1.1 Chunked Transfer Encoding 解码器"
description: "miwget lesson 7"
pubDate: "2026-12-20"
tags: ["网络编程","miwget","chatgpt"]
series: "miwget"
---
> Linux（Arch Linux / Ubuntu）+ C++20；前置：TCP 字节流、Socket、HTTP 响应头解析。

## 一、本课目标

- 理解为什么 HTTP/1.1 需要 chunked transfer coding。
- 读懂十六进制 chunk size、data、CRLF、零长度终止块和 trailer。
- 实现能处理任意网络分片的增量 decoder。
- 用状态机保存解析进度，并检查非法输入与资源上限。

本课先离线实现，不连接 Socket，以便单独验证协议解析逻辑。

## 二、Chunked 的用途与格式

`Content-Length` 要求发送方预先知道 body 的准确字节数。动态内容可能无法提前知道长度，因此 HTTP/1.1 可以把 body 分成多个 chunk，每个 chunk 前面携带长度，最后用零长度 chunk 结束。

```text
4\r\nWiki\r\n
5\r\npedia\r\n
0\r\n
\r\n
```

解码结果：`Wikipedia`。

格式概览：

```text
chunk-size [; chunk-ext]\r\n
chunk-data\r\n
...
0\r\n
trailer-fields
\r\n
```

- size 是十六进制，表示后续 data 的字节数。
- data 是任意字节，里面可能包含 CRLF。
- 每块 data 后必须有 CRLF。
- 零长度 chunk 表示普通 data 结束。
- trailer 结束后还有一个空行，整个 chunked body 才完成。

**不要在 data 中搜索 CRLF 来定界。** 必须按 size 精确读取。

## 三、为什么需要增量解析

TCP 是字节流。一次 `recv()` 可能只拿到 size 行的一半，也可能拿到 data 的一部分，或一次拿到多个 chunk。解析器不能假设输入恰好按协议边界到达。

例如下面三次输入必须和一次输入完整消息得到相同结果：

```text
feed("4\r")
feed("\nWi")
feed("ki\r\n5\r\npedia\r\n0\r\n\r\n")
```

当前数据不足但尚未违反语法时，状态应保持 incomplete，而不是 error。

## 四、状态机

| 状态 | 工作 |
|---|---|
| `size_line` | 读取 CRLF 结束的长度行 |
| `data` | 精确读取 size 个字节 |
| `data_crlf` | 验证 data 后的 CRLF |
| `trailers` | 读取 trailer，空行表示结束 |
| `done` | 解码完成 |
| `error` | 输入非法或超过限制 |

```text
size_line --size > 0--> data --> data_crlf --> size_line
    |
  size = 0
    v
 trailers --空行--> done
```

## 五、完整可运行代码

保存为 `chunked_decoder.cpp`：

```cpp
#include <charconv>
#include <cstddef>
#include <iostream>
#include <string>
#include <string_view>
#include <system_error>
#include <utility>

class ChunkedDecoder {
public:
    enum class State { size_line, data, data_crlf, trailers, done, error };

    explicit ChunkedDecoder(std::size_t max_body = 64 * 1024 * 1024)
        : max_body_(max_body) {}

    bool feed(std::string_view input) {
        if (state_ == State::error) return false;
        if (state_ == State::done) {
            if (!input.empty()) fail("bytes after message end");
            return state_ != State::error;
        }
        pending_.append(input.data(), input.size());
        process();
        return state_ != State::error;
    }

    bool done() const { return state_ == State::done; }
    bool failed() const { return state_ == State::error; }
    const std::string& body() const { return body_; }
    const std::string& error() const { return error_; }

private:
    State state_ = State::size_line;
    std::size_t max_body_;
    std::size_t remaining_ = 0;
    std::string pending_, body_, error_;

    void fail(std::string message) {
        state_ = State::error;
        error_ = std::move(message);
    }

    bool take_line(std::string& line) {
        const auto pos = pending_.find("\r\n");
        if (pos == std::string::npos) return false;
        line.assign(pending_.data(), pos);
        pending_.erase(0, pos + 2);
        return true;
    }

    bool parse_size(std::string_view line, std::size_t& size) {
        // 忽略扩展字段语义，但允许分号后的扩展文本存在。
        const auto semi = line.find(';');
        const auto digits = line.substr(0, semi);
        if (digits.empty()) return false;

        for (char c : digits) {
            const bool is_hex = (c >= '0' && c <= '9') ||
                                (c >= 'a' && c <= 'f') ||
                                (c >= 'A' && c <= 'F');
            if (!is_hex) return false;
        }

        std::size_t value = 0;
        auto [ptr, ec] = std::from_chars(
            digits.data(), digits.data() + digits.size(), value, 16);
        if (ec != std::errc{} || ptr != digits.data() + digits.size())
            return false;
        size = value;
        return true;
    }

    void process() {
        while (state_ != State::error && state_ != State::done) {
            if (state_ == State::size_line) {
                std::string line;
                if (!take_line(line)) return;
                std::size_t size = 0;
                if (!parse_size(line, size)) {
                    fail("invalid chunk size line");
                    return;
                }
                if (size == 0) {
                    state_ = State::trailers;
                    continue;
                }
                if (body_.size() > max_body_ ||
                    size > max_body_ - body_.size()) {
                    fail("decoded body exceeds configured limit");
                    return;
                }
                remaining_ = size;
                state_ = State::data;
                continue;
            }

            if (state_ == State::data) {
                if (pending_.empty()) return;
                const auto count = pending_.size() < remaining_
                    ? pending_.size() : remaining_;
                body_.append(pending_.data(), count);
                pending_.erase(0, count);
                remaining_ -= count;
                if (remaining_ == 0) state_ = State::data_crlf;
                else return;
                continue;
            }

            if (state_ == State::data_crlf) {
                if (pending_.size() < 2) return;
                if (pending_[0] != '\r' || pending_[1] != '\n') {
                    fail("missing CRLF after chunk data");
                    return;
                }
                pending_.erase(0, 2);
                state_ = State::size_line;
                continue;
            }

            if (state_ == State::trailers) {
                std::string line;
                if (!take_line(line)) return;
                if (line.empty()) {
                    state_ = State::done;
                    if (!pending_.empty())
                        fail("unexpected bytes after chunked message");
                    return;
                }
                const auto colon = line.find(':');
                if (colon == std::string::npos || colon == 0) {
                    fail("invalid trailer field");
                    return;
                }
            }
        }
    }
};

static void show(const char* label, const ChunkedDecoder& d) {
    std::cout << label << ": ";
    if (d.failed()) std::cout << "ERROR: " << d.error();
    else if (d.done()) std::cout << "COMPLETE: [" << d.body() << "]";
    else std::cout << "INCOMPLETE";
    std::cout << '\n';
}

int main() {
    const std::string message =
        "4\r\nWiki\r\n5\r\npedia\r\n0\r\n\r\n";

    ChunkedDecoder whole;
    whole.feed(message);
    show("whole input", whole);

    ChunkedDecoder bytewise;
    for (char c : message)
        if (!bytewise.feed(std::string_view(&c, 1))) break;
    show("one-byte fragments", bytewise);

    ChunkedDecoder bad;
    bad.feed("1\r\nX!!0\r\n\r\n");
    show("bad data delimiter", bad);

    ChunkedDecoder limited(4);
    limited.feed("5\r\nHello\r\n0\r\n\r\n");
    show("body limit = 4", limited);

    ChunkedDecoder trailer;
    trailer.feed("3\r\nabc\r\n0\r\nX-Checksum: demo\r\n\r\n");
    show("with trailer", trailer);
}
```

## 六、编译与运行

```bash
g++ -std=c++20 -Wall -Wextra -Wpedantic -O2 \
    chunked_decoder.cpp -o chunked_decoder
./chunked_decoder
```

预期输出：

```text
whole input: COMPLETE: [Wikipedia]
one-byte fragments: COMPLETE: [Wikipedia]
bad data delimiter: ERROR: missing CRLF after chunk data
body limit = 4: ERROR: decoded body exceeds configured limit
with trailer: COMPLETE: [abc]
```

## 七、实验任务

1. 把 chunk size `4` 改成 `A`，并提供 10 字节 data，确认十六进制 A 等于十进制 10。
2. 把输入分片大小改成 2、3、7 字节，检查结果是否一致。
3. 把 data 后的 CRLF 改为 `!!`，确认 decoder 报错。
4. 只输入 `5\r\nabc`，此时应是 incomplete，而不是 error。
5. 将 trailer 拆成多次 `feed()`，确认状态机可以继续解析。

## 八、验收标准

- [ ] 能解释 chunk size 为什么是十六进制。
- [ ] 能解释 data 为什么不能通过搜索 CRLF 定界。
- [ ] 能画出状态机。
- [ ] 一次性输入和逐字节输入结果一致。
- [ ] 不完整输入不会被误判为非法输入。
- [ ] 非法 CRLF、非法 size、超限 body 会被拒绝。
- [ ] 能解释零长度 chunk 与 trailer 结束空行的区别。

## 九、思考题

1. 为什么解析器需要保存 `remaining_`？
2. 声明 chunk size 为 1000，目前只收到 20 字节，应该报错还是等待？
3. 为什么必须限制解码后的 body 大小？
4. `done` 后如果还有字节，可能是什么？支持 keep-alive 时应如何处理？
5. 为什么状态机比一连串临时字符串查找更适合处理分片输入？

## 十、技术边界

这是教学用 decoder，不是完整 HTTP 实现：

- 不解释 chunk extensions 的语义。
- trailer 只做基本格式检查，不保存，也未实现完整字段语法。
- 不支持一个 chunked 消息后紧跟下一条 HTTP 消息；额外字节会被视为错误。
- 没有 Socket、超时、TLS 或 HTTP 响应头解析。

**核心结论：网络输入可以任意分片，解析器必须保存状态，并且只在协议条件满足时推进状态。**
