# 新开发环境迁移

脚本是路径无关的，换电脑后主要重新准备工具、依赖和凭据。

## 需要什么

- Linux / macOS / WSL（Windows 原生 PowerShell 不适合当前 Bash 脚本）
- Node.js **>= 22.23.4**；仓库 `.nvmrc` 为 24
- npm、git、bash、tar
- Alibaba Cloud Workbench CLI（`npm run deploy:ecs` 使用）
- GitHub SSH key（拉私有仓库/推送）

## 迁移步骤

```bash
git clone git@github.com:Shayne-16/shayne-blogserver.git
cd shayne-blogserver

# 有 nvm 的话
nvm use

# 严格按 lockfile 安装；不要直接拷贝旧 node_modules
npm ci

# 创建本地部署配置（不要提交）
cat > .env.deploy.local <<'ENV'
INSTANCE_ID=i-xxxxxxxxxxxxxxxx
REGION=cn-hangzhou
REMOTE_ROOT=/var/www/your-site
SITE_URL=https://mishayne.cn
ENV
chmod 600 .env.deploy.local
```

然后确认 `workbench` 已安装并完成凭证配置：

```bash
workbench --version
```

首次运行部署前先本地构建：

```bash
npm run build
npm run preview
npm run deploy:ecs
```

## 不会跟着仓库走的东西

| 项目 | 处理 |
| --- | --- |
| `.env.deploy.local` | 新机器手动创建或安全迁移，**不要提交** |
| `~/.workbench` 凭证 | 在新机器重新配置，或安全迁移 |
| GitHub SSH 私钥 | 推荐新机器新 key，公钥加到 GitHub |
| `node_modules` | `npm ci` 重新装 |
| `dist` | 重新构建 |
| `.qoder/` 等 IDE 配置 | 已 gitignore，本地设置 |
| 服务器 Nginx/证书/release | 属于服务器，不在本地仓库 |

## 如果换的是服务器，不是电脑

`deploy:ecs` 只负责把新构建发到**已经存在的**站点目录并切换 `current`。换服务器还需要额外做：

- 安装 Nginx、创建站点目录
- 配 `server_name`、HTTPS 证书
- 配安全组和 DNS
- 首次创建 `releases/` 与 `current`

这些不在 `deploy:ecs` 的职责内；参考 `docs/DEPLOY.md`。

## Windows 注意

`npm run new`、`npm run sync`、`npm run build` 是 Node 命令，原生 Windows 可用。  
`npm run deploy:ecs` 是 Bash 脚本，建议 WSL；不要在 PowerShell 里直接跑。

## 版本建议

- 用 Node 24 LTS
- `npm ci` 而不是 `npm install`
- 如果 `sharp` 安装失败，先确认 Node 版本和平台，再清 `node_modules` 重装
- Workbench CLI 升级后先跑一次 `npm run build` 和小流量发布验证
