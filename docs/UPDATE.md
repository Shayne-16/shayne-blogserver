# 更新网站（含文章）

服务器只保存静态产物，**不要在服务器上直接改 `current` 里的文件**。正确流程是：本地重新构建，上传一个新的 release，再切换软链接。

## 1. 更新文章

文章源在 [Shayne-16/blogs](https://github.com/Shayne-16/blogs)：

```bash
git add .
git commit -m "post: ..."
git push
```

回到站点仓库：

```bash
npm run sync     # 可选：先看同步输出
npm run build    # prebuild 会自动再跑一次 --soft 同步
```

`prebuild` 会拉取 Markdown，并把相对图片下载、校验、转成 WebP 放到 `public/blog-assets/`；不会读取服务器本地文件。

本地预览：

```bash
npm run preview
```

## 2. 配置一次部署环境

在站点根目录创建 `.env.deploy.local`（**不要提交**）：

```bash
INSTANCE_ID=i-xxxxxxxxxxxxxxxx
REGION=cn-hangzhou
REMOTE_ROOT=/var/www/your-site
SITE_URL=https://your-domain.com
```

- `INSTANCE_ID`：你的 ECS 实例 ID
- `REMOTE_ROOT`：服务器上的站点根目录，下面的目录结构是 `releases/` + `current`
- `SITE_URL`：线上实际地址；没有域名就用当前 HTTP 地址

`.gitignore` 已经忽略 `.env.deploy.local`，不要把它推到 GitHub。

## 3. 一键更新

```bash
npm run deploy:ecs
```

它会做：

```text
npm run build
→ tar dist
→ workbench upload
→ 服务器解压到 releases/<时间戳>
→ current 指向新目录
→ nginx -t && systemctl reload nginx
```

首次使用前确认本机 `workbench` 已配置好凭证。

## 4. 手动更新（不想用脚本）

```bash
SITE_URL="$SITE_URL" npm run build
tar -czf /tmp/blog-dist.tar.gz -C dist .

workbench upload /tmp/blog-dist.tar.gz /tmp/ \
  -i "$INSTANCE_ID" -r "$REGION" -f

workbench exec -i "$INSTANCE_ID" -r "$REGION" -c "
  set -e
  mkdir -p $REMOTE_ROOT/releases/$STAMP
  tar -xzf /tmp/blog-dist.tar.gz -C $REMOTE_ROOT/releases/$STAMP
  ln -sfn $REMOTE_ROOT/releases/$STAMP $REMOTE_ROOT/current
  nginx -t
  systemctl reload nginx
"
```

## 5. 回滚

```bash
workbench exec -i "$INSTANCE_ID" -r "$REGION" -c "
  ls -1dt $REMOTE_ROOT/releases/*
  ln -sfn $REMOTE_ROOT/releases/<旧版本目录> $REMOTE_ROOT/current
  nginx -t && systemctl reload nginx
"
```

## 6. 可选：在服务器上构建

服务器是 2C2G，当前没有 Node；这次采用的是**本地构建 + 上传静态产物**，更稳也更快。

如果一定要在服务器上 `git pull` 后构建，需要：

1. 安装 Node.js ≥ 22 和 git
2. 给服务器配置一个只读 Deploy Key，能拉取站点私有仓库
3. `npm ci && npm run build`
4. 把 `dist/` 放进 `releases/<时间戳>/`，切换 `current`，reload Nginx
5. 用 cron 或 GitHub Actions 触发；注意 2G 内存构建时可能需要限制并发/加 swap

对个人博客来说，本地构建 + 一键上传通常更省事。

## 注意

- 不要提交 `.env.deploy.local`、真实 IP、实例 ID、服务器路径或邮箱。
- 旧版本 release 不要立刻全部删除，保留最近 3–5 个方便回滚。
