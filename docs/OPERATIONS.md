# 长期运营手册

> 当前状态快照：2026-12-10。真实服务器 IP、实例 ID、邮箱不写入仓库；部署配置放 `.env.deploy.local`（已 gitignore）。

## 1. 项目状态

| 模块 | 状态 | 下一步 |
| --- | --- | --- |
| 站点代码 | 本地 `main` 干净；`origin/main` 已同步 | 保持每个功能单独 commit |
| 域名 | `mishayne.cn` 已上线，HTTP 301 → HTTPS | 保持自动续费 |
| 备案 | 已完成 | 保持备案信息与实际内容一致 |
| 线上访问 | `https://mishayne.cn` 200，Let's Encrypt 证书生效 | 监控证书续期 |
| 文章同步 | 正常，当前 2 篇 | 在 `Shayne-16/blogs` 写作 |
| 搜索 / RSS / Sitemap | 正常 | 域名上线后重新构建 |
| 评论 Giscus | 未配置 | 备案通过后再开 |
| 部署 | `npm run deploy:ecs` 已可用（`.env.deploy.local` 本地配置） | 保持最近 3–5 个 release |
| 隐私 | 当前文件、线上页面已无邮箱/IP/实例 ID；源图 EXIF 已清理 | **GitHub 仓库仍为 public，见 P0** |

## 2. P0：先处理 GitHub 旧仓库

当前 `shayne-blogserver` 仍是 **public**，而且远端还保留旧 tag：

```text
baseline-pre-blue-isle
v1.0.0
v2.0.0
v2.1.0
```

这些 tag 指向含旧个人信息的 commit。**新 commit 不会抹掉旧历史。**

### 立即做

1. GitHub 仓库 → Settings → General → Danger Zone → **Change visibility → Private**。
2. 删除远端旧 tag：

```bash
git push origin --delete baseline-pre-blue-isle v1.0.0 v2.0.0 v2.1.0
```

3. 确认只剩干净 tag：

```bash
git ls-remote --tags origin
```

应只看到 `v2.3.0`。

> 最彻底的方式是删除旧仓库，新建一个 **private** 仓库，只推当前 `main` 和 `v2.3.0`。旧 commit 即使删 tag 仍可能通过 SHA 访问；**public 仓库必须改 private 或删除**。

## 3. 域名与备案

### 3.1 .cn 实名

- 阿里云域名控制台 → `mishayne.cn` → 实名认证
- 域名持有人需与 ICP 主体一致
- 审核 1–3 天；未实名会 `serverHold`

### 3.2 ECS 备案资格

- ECS 需有公网 IP
- 通常需包年包月且剩余时长满足要求
- 在 ECS 控制台申请**备案服务号**
- 按量付费实例可能无法申请，先确认

### 3.3 ICP 备案

阿里云 → 备案 → 个人主体：

- 主办者：本人
- 域名：`mishayne.cn`
- 服务器：当前 ECS
- 网站名称：`时寒blog`
- 内容：个人技术博客，无商业推广
- Giscus 保持关闭，审核通过后再开

备案期间继续用 IP 访问。通过后再做 DNS 和 HTTPS。

### 3.4 DNS

阿里云 DNS：

```text
@    A    <SERVER_IP>
www  A    <SERVER_IP>
TTL  600
```

### 3.5 Nginx

```nginx
server_name mishayne.cn www.mishayne.cn;
```

`www` 建议 301 到主域名。

### 3.6 HTTPS

```bash
sudo apt install certbot python3-certbot-nginx
sudo certbot --nginx -d mishayne.cn -d www.mishayne.cn
```

证书自动续期。然后：

```bash
SITE_URL=https://mishayne.cn npm run build
npm run deploy:ecs
```

## 4. 日常写作与发布

### 写文章

在本地写（推荐）：

```bash
npm run new -- my-post "文章标题"
# 编辑 src/content/blog/my-post.md，draft 改为 false
npm run build
npm run deploy:ecs
```

如果仍使用 GitHub：

```bash
git add .
git commit -m "post: ..."
git push
```

### 发布

```bash
cd /path/to/blog-server
npm run build
npm run preview    # 可选
npm run deploy:ecs
```

`npm run deploy:ecs` 会：

1. 构建（不会自动同步 GitHub；需要时先 `npm run sync`）
2. 上传 tar
3. 服务器解压到 `releases/<时间戳>`
4. 切换 `current`
5. `nginx -t` + reload

### 部署环境

`.env.deploy.local`（不提交）：

```bash
INSTANCE_ID=i-xxxxxxxxxxxxxxxx
REGION=cn-hangzhou
REMOTE_ROOT=/var/www/your-site
SITE_URL=https://mishayne.cn
```

第一次使用前确认 `workbench` 已登录/配置凭证。

### 回滚

```bash
workbench exec -i "$INSTANCE_ID" -r "$REGION" -c "
  ls -1dt $REMOTE_ROOT/releases/*
  ln -sfn $REMOTE_ROOT/releases/<旧版本> $REMOTE_ROOT/current
  nginx -t && systemctl reload nginx
"
```

## 5. 例行维护

### 每周

- 看一次站点首页、文章页、404
- 看 Nginx 错误日志是否有异常
- 确认最新文章已同步

### 每月

- 检查域名、ECS、证书到期时间
- 检查磁盘：`df -h`
- 检查内存/swap：`free -h`
- 保留最近 3–5 个 release，清理更旧版本

### 每年

- 域名续费（建议自动续费 + 到期前 30 天提醒）
- ECS 续费
- 证书自动续期确认
- 备份：Git 私有仓库 + 服务器 release

## 6. 安全与隐私

- **不要把** `.env.deploy.local`、真实 IP、实例 ID、邮箱、token、私钥提交到仓库
- GitHub 仓库保持 **private**
- 使用 SSH key，不再用账号密码 push
- 阿里云账号开 2FA；安全组只放行必要端口
- Nginx 只做静态文件，不跑 Node 常驻进程
- 源图上传前剥 EXIF
- 公开页面不放邮箱；联系走 GitHub / Codeberg
- 定期检查旧 commit/tag 是否有敏感信息

## 7. 后续可选

- [ ] 域名 + ICP + HTTPS
- [ ] Giscus 评论
- [ ] 百度/Google 站长提交 sitemap
- [ ] 简单 uptime 监控
- [ ] GitHub Actions 自动构建发布
- [ ] 服务器源码构建（需要 Node + Deploy Key，2G 内存谨慎）
