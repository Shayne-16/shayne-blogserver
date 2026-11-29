# 部署与运维手册

目标环境：**阿里云 ECS · 2 核 2G · Ubuntu 22.04 / 24.04 LTS**。

最终形态：服务器上只有 Nginx 和一堆静态文件，没有 Node、没有数据库、没有常驻应用进程。

```
本地                                   云服务器
┌──────────────────────┐               ┌─────────────────────────────┐
│ npm run build        │   rsync       │ /var/www/blog/          │
│  ├─ dist/*.html      │ ────────────▶ │   ├─ releases/20261120-…/   │
│  ├─ dist/_astro/*    │               │   ├─ releases/20261119-…/   │
│  ├─ dist/og.png      │               │   └─ current -> releases/…  │
│  └─ dist/search-index│               │                             │
└──────────────────────┘               │ Nginx ──▶ 浏览器            │
                                       └─────────────────────────────┘
```

---

## 1. 准备清单

开始之前确认：

- [ ] 一台 Ubuntu 24.04 LTS 云服务器，已绑定公网 IP
- [ ] 一个域名，A 记录指向服务器公网 IP（例如 `blog.example.com`）
- [ ] 云服务器安全组放行 **22（SSH）、80（HTTP）、443（HTTPS）**
- [ ] 如果服务器在中国大陆，域名已完成 **ICP 备案**（否则 80/443 可能被服务商拦截）
- [ ] 本地已安装 **Node.js ≥ 22.23.4**
- [ ] 本地能通过 SSH key 登录服务器

> 域名解析生效可能需要几分钟到几小时。可以在本地执行 `dig +short blog.example.com` 确认。

---

## 2. 创建部署用户（推荐）

不建议直接用 root 部署。以 root 登录服务器一次，创建一个普通用户：

```bash
# 在服务器上（root）
adduser deploy
usermod -aG sudo deploy

# 把 root 的 SSH key 复制给 deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
cp /root/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys
```

在**本地**验证可以登录：

```bash
ssh deploy@<服务器IP>
```

如果登录失败，先不要关闭 root 登录。确认成功后再考虑加固 SSH。

---

## 3. 配置部署参数

在项目根目录：

```bash
cp .env.deploy.example .env.deploy
```

编辑 `.env.deploy`：

```ini
DEPLOY_HOST=47.xx.xx.xx          # 服务器公网 IP 或域名
DEPLOY_USER=deploy               # SSH 用户
SSH_PORT=22
DEPLOY_DOMAIN=blog.example.com   # 站点域名
CERTBOT_EMAIL=you@example.com    # 证书到期通知邮箱
SITE_URL=https://blog.example.com
APP_DIR=/var/www/blog
KEEP_RELEASES=5
```

`.env.deploy` 已在 `.gitignore` 中，不会被提交。

---

## 4. 首次初始化服务器

```bash
npm run deploy:setup
```

这个命令会：

1. 把 `deploy/` 上传到服务器的 `/tmp/lanyu-deploy/`；
2. 通过 `sudo` 执行 `deploy/setup-server.sh`，安装 **Nginx、certbot、rsync、ufw**；
3. 创建 `/var/www/blog/releases` 与 `/var/www/certbot`；
4. 配置 UFW 防火墙（放行 SSH 与 Nginx）；
5. 写入初始 HTTP 配置并启动 Nginx；
6. 通过 certbot 申请 Let's Encrypt 证书并开启 HTTPS；
7. 替换为完整的 `deploy/nginx/blog.conf`（缓存、压缩、安全响应头）；
8. 继续执行一次完整构建与发布。

执行过程中可能要求输入 `deploy` 用户的 sudo 密码。

### 如果自动初始化失败

常见原因是 DNS 还没生效或 80 端口未放行。先修复，再重新执行：

```bash
npm run deploy:setup
```

也可以手动执行：

```bash
# 本地：上传部署文件
rsync -az deploy/ deploy@<IP>:/tmp/lanyu-deploy/

# 服务器：执行初始化
ssh -t deploy@<IP> "sudo bash /tmp/lanyu-deploy/setup-server.sh blog.example.com you@example.com"
```

证书暂时申请不下来也没关系：脚本会保留 HTTP 配置，站点仍可访问。证书就绪后重新执行即可。

---

## 5. 日常发布

```bash
npm run dev       # 本地写作、预览
npm run build     # 可选：先确认构建通过
npm run deploy    # 发布
```

`npm run deploy` 做了这些事：

1. 使用 `.env.deploy` 里的 `SITE_URL` 构建（保证 canonical / RSS / sitemap 正确）；
2. 上传到新目录 `/var/www/blog/releases/<时间戳>/`；
3. 原子地把 `current` 软链接指向新目录；
4. 删除超出 `KEEP_RELEASES` 的旧版本；
5. 请求首页和搜索索引，确认返回 200。

整个过程通常不到 30 秒。

### 回滚

```bash
npm run deploy:rollback
```

会把 `current` 指向上一个发布目录，并输出切换结果。旧版本默认保留 5 个。

---

## 6. 上线后检查

```bash
curl -I https://blog.example.com/
curl -I https://blog.example.com/rss.xml
curl -I https://blog.example.com/search-index.json
curl -I https://blog.example.com/sitemap-index.xml
```

浏览器里确认：

- [ ] HTTP 自动跳转 HTTPS，证书有效
- [ ] 首页、文章页、标签页、归档页正常
- [ ] 中文标签链接可访问（例如 `/tags/前端/`）
- [ ] `⌘/Ctrl + K` 能打开搜索并搜到中文关键词
- [ ] 刷新任意文章页不出现 404
- [ ] 深色模式切换正常，刷新后保持
- [ ] RSS 阅读器能订阅 `/rss.xml`
- [ ] 分享链接时 OG 图正常显示（可用浏览器开发者工具或社交平台调试器检查）

---

## 7. 服务器常用命令

```bash
# Nginx 状态 / 配置检查 / 重载
sudo systemctl status nginx
sudo nginx -t
sudo systemctl reload nginx

# 查看日志
sudo tail -f /var/log/nginx/lanyu.access.log
sudo tail -f /var/log/nginx/lanyu.error.log

# 证书续期（certbot 自带定时器，通常无需手动操作）
sudo certbot renew --dry-run
systemctl list-timers | grep certbot

# 查看站点目录与版本
ls -lt /var/www/blog/releases/
readlink -f /var/www/blog/current

# 磁盘与内存
df -h
free -h
```

### 2G 内存建议

静态站点本身占用极低，Nginx 常驻通常只有十几 MB。仍然建议加一块 swap，防止极端情况 OOM：

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h
```

**不要把构建放到服务器上。** Astro 构建加图片处理可能占用 1G 以上内存，本地构建、上传产物才是 2C2G 的正确用法。

---

## 8. 缓存策略

`deploy/nginx/blog.conf` 里已经配好：

| 路径 | 策略 | 原因 |
| --- | --- | --- |
| `/_astro/*` | `1y` + `immutable` | 文件名带内容哈希，内容变则文件名变 |
| 图片 / 字体 | `30d` | 很少变化 |
| HTML | `no-cache` | 发布后立即生效 |
| `/search-index.json` | `no-cache` | 新文章需要立刻被搜到 |
| `/rss.xml` | `10m` | 兼顾新鲜度与流量 |
| `sitemap*.xml` | `1h` | 更新频率低 |

发布不需要重启 Nginx：`current` 软链接切换后，新请求会立刻读到新文件。

---

## 9. 故障排查

### 打开是 403 Forbidden

Nginx 没有权限读取文件。修复所有权与权限：

```bash
sudo chown -R deploy:www-data /var/www/blog
sudo find /var/www/blog -type d -exec chmod 755 {} \;
sudo find /var/www/blog -type f -exec chmod 644 {} \;
```

并确认 `current` 软链接存在：

```bash
ls -l /var/www/blog/current
```

### 文章页刷新 404

Nginx 的 `try_files` 没生效。确认配置里有：

```nginx
try_files $uri $uri/ $uri.html =404;
```

修改后执行 `sudo nginx -t && sudo systemctl reload nginx`。

### 中文标签链接 404

- 确认服务器文件系统与 Nginx 使用 UTF-8（默认即是）；
- 确认 rsync 上传时没有转码；
- 用 `ls /var/www/blog/current/tags/` 查看目录名；
- 直接访问 URL 编码后的地址，例如 `/tags/%E5%89%8D%E7%AB%AF/`。

### HTTPS 证书申请失败

依次检查：

```bash
dig +short blog.example.com          # 是否指向本机
curl -I http://blog.example.com/     # 80 是否可达
sudo ufw status                      # 防火墙
```

阿里云安全组也需要放行 80/443。修复后重新运行 `npm run deploy:setup`。

### 发布提示 Permission denied

`deploy` 用户对 `/var/www/blog` 没有写权限：

```bash
sudo chown -R deploy:www-data /var/www/blog
```

### 搜索没有结果

- 确认 `https://你的域名/search-index.json` 返回 JSON；
- 构建后才有索引；`astro dev` 下也可以访问，但需要重新构建以包含新文章；
- 浏览器控制台若报 404，检查 Nginx 是否托管了该文件。

### 评论区空白

- 确认 `src/config.ts` 中 Giscus 四项都已填写；
- 确认 GitHub 仓库已安装 giscus App，且 Discussions 已开启；
- 浏览器插件（广告拦截）可能拦截 `giscus.app`；
- 重新部署后强制刷新页面。

### 样式或脚本没有更新

HTML 是 `no-cache`，通常刷新即可。若使用了 CDN，需要对 HTML 做回源或刷新缓存。`/_astro/` 文件名带哈希，不会有旧缓存问题。

---

## 10. 安全加固（可选但推荐）

确认能用 key 登录后，关闭密码登录：

```bash
sudo tee /etc/ssh/sshd_config.d/99-hardening.conf > /dev/null <<'EOF'
PasswordAuthentication no
PermitRootLogin prohibit-password
EOF
sudo sshd -t
sudo systemctl reload ssh
```

其他建议：

- 开启 `unattended-upgrades` 自动安装安全更新；
- 只开放 22/80/443，数据库端口一律不暴露；
- 定期 `sudo apt update && sudo apt upgrade`；
- 不在服务器上存放任何密钥、`.env` 或数据库；
- 如需 CSP，注意 Giscus 需要 `https://giscus.app` 的 `script-src` 与 `frame-src`，主题初始化脚本是内联的，需要 nonce/hash 或 `'unsafe-inline'`。

---

## 11. 备份与迁移

**真正的备份是 Git 仓库**：文章是 Markdown，配置在代码里，图片在 `src/assets/`。服务器可以随时重建。

迁移到新服务器：

1. 新服务器执行第 2–4 步；
2. 修改 `.env.deploy` 的 `DEPLOY_HOST` / `DEPLOY_DOMAIN` / `SITE_URL`；
3. `npm run deploy:setup && npm run deploy`；
4. 把域名 A 记录指向新 IP。

服务器上的 `releases/` 只是构建产物，不需要备份。证书由 certbot 自动管理，也可以重新签发。

---

## 12. 为什么不让服务器跑 Node

| | Node 常驻 | 纯静态 |
| --- | --- | --- |
| 内存 | 100–500 MB | 10–30 MB |
| 进程管理 | PM2/systemd、日志、崩溃重启 | 无需管理 |
| 安全面 | 运行时、依赖漏洞 | 只有 Nginx |
| 发布 | 上传代码 + 重启 | 上传文件 |
| 回滚 | 切分支 + 重新构建 | 切软链接 |

对一个内容型博客，静态输出几乎总是更优解。**把复杂度留在构建时，把简单留给运行时。**
