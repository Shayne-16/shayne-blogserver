# 时寒blog

一个深蓝极简的个人静态博客，写技术文章，也放一些自己折腾的小工具。

作者：**时寒（Shayne）**，软件工程在读。

![时寒blog](public/og.png)

## 特性

- **本地写作**：直接在 `src/content/blog/` 写 Markdown，`npm run new` 新建草稿；GitHub 同步保留为可选命令，不再在 build 时强制覆盖本地文章。
- **KaTeX**：文章里的 `$...$` / `$$...$$` 在浏览器端渲染，代码块不会被误处理。
- **深蓝极简**：默认深色，冰蓝浅色可切换；无纸感暖色。
- **两个看板娘**：dafish（小深）在首页和浮游挂件，qwen（小千）在 404 和关于页；全部透明底，不加卡片背景，不带文字气泡。
- **浮游挂件**：拖拽、贴边、镜像、Q 弹、点击冒泡、收起/展开，按/松音效与静音键；位置和状态本地记忆。
- **本地搜索**：构建时生成 JSON 索引，`Ctrl/⌘ + K` 打开，支持中文与键盘导航。
- **评论 / SEO**：Giscus、RSS、Sitemap、Open Graph、JSON-LD；每篇文章自动生成分享图。
- **部署**：Nginx + rsync/软链接发布与回滚。

## 看板娘

- **dafish（小深）**：`public/dafish.webp`，首页、搜索、页脚和右下角浮游挂件。
- **qwen（小千）**：`public/qwen.webp`，404 与关于页；只保留人物本身，气泡和文字已移除。
- 两张图都只做了去底，没有在页面里加卡片背景、圆角底板或渐变。
- 挂件文案在 `src/components/DafishWidget.astro` 的 `lines` 数组；首页气泡在 `src/pages/index.astro` 的 `DafishAvatar` 调用处。
- 音效来自 [dsh-whale-widget](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget)（MIT），文件在 `public/audio/`。

## 文章写作与同步

推荐在本地写：

```bash
npm run new -- my-post "文章标题"
# 编辑 src/content/blog/my-post.md，把 draft 改成 false
npm run build
npm run deploy:ecs
```

详细步骤见 **[docs/WRITING.md](docs/WRITING.md)**。

如果仍想用 GitHub：

```bash
npm run sync
```

这只是可选的同步，`npm run build` 不会自动执行，避免覆盖本地文章。

- 脚本：`scripts/sync-blogs.mjs`
- 已同步文章：`src/content/blog/*.md`，清单位于 `.synced.json`
- 标题、日期、标签和 featured 在 `scripts/sync-blogs.mjs` 的 `overrides` 里配置；新文章会从首个标题和首个提交日期推断。
- 图片会从 GitHub blob 下载，限制大小与类型，重新编码为 WebP，存到 `public/blog-assets/<slug>/`。
- **不读取服务器文件**，也不信任远程 SVG/HTML 图片。
- 删除 `blogs` 仓库里的文章后，再次同步会清理对应的 Markdown 和图片；不会动手写文章。

## 技术栈

| 部分 | 选择 |
| --- | --- |
| 框架 | Astro 7（静态输出 + 内容集合） |
| 样式 | 手写 CSS（自定义属性、明暗主题、视图过渡） |
| 数学 | KaTeX |
| 搜索 | 构建时 JSON 索引 + 浏览器本地匹配 |
| 评论 | Giscus |
| 部署 | Nginx + rsync + 软链接 |

## 快速开始

要求 **Node.js ≥ 22.23.4**。

```bash
npm install
npm run dev        # http://localhost:4321
npm run build      # 产物在 dist/
npm run preview    # 预览构建结果
```

## 目录

```
.
├── deploy/
│   ├── nginx/blog.conf        # 域名 + HTTPS 版
│   ├── nginx/ip.conf          # IP 直连版模板（HTTP）
│   └── setup-server.sh        # 服务器初始化 + HTTPS
├── docs/
│   ├── DEPLOY.md              # 通用部署
├── public/
│   ├── audio/                 # dafish 按下/松开音效
│   ├── dafish.webp            # dafish 完整半身
│   ├── qwen.webp              # qwen 透明人物
│   ├── avatar.webp            # 时寒头像
│   └── og.png
├── scripts/
│   ├── sync-blogs.mjs         # 博客仓库同步
│   ├── generate-assets.mjs    # 封面、OG、favicon
│   ├── deploy.sh              # 域名版 rsync 发布
│   └── new-post.mjs
├── src/
│   ├── assets/illustrations/  # 插画源图
│   ├── components/            # DafishAvatar、DafishWidget、搜索、页脚等
│   ├── content/blog/          # 同步来的文章 + .synced.json
│   ├── config.ts              # 站名、作者、导航、社交链接、Giscus
│   ├── layouts/
│   ├── pages/
│   └── styles/global.css
└── astro.config.mjs
```

## 配置

编辑 `src/config.ts`：

- `SITE.title` / `titleEn` / `tagline` / `description`
- `SITE.author`：中文名、英文名、身份、简介、头像、邮箱
- `SITE.nav`、`SITE.socials`（GitHub / Codeberg 已填）
- `SITE.giscus`、`SITE.since`、`footerNote`、`license`

主题色在 `src/styles/global.css` 的 `:root` 与 `[data-theme='dark']`。封面、OG、favicon 由 `npm run assets` 重新生成（头像使用 `public/avatar.webp`，不再生成字母头像）。

## 部署

```bash
SITE_URL=https://your-domain.com npm run build
```

把 `dist/` 上传到任意 Nginx 站点目录即可；域名、HTTPS、rsync 发布和回滚步骤见 **[docs/DEPLOY.md](docs/DEPLOY.md)**。

> 仓库不包含真实服务器地址、实例 ID、登录凭据或部署日志。正式上线建议使用域名 + HTTPS；中国大陆服务器使用域名对外提供网站通常还需要 ICP 备案。

## 新环境

换电脑后的工具、依赖和凭据清单见 **[docs/SETUP.md](docs/SETUP.md)**。

## 运营

长期维护、域名/备案、发布、回滚、备份和安全清单见 **[docs/OPERATIONS.md](docs/OPERATIONS.md)**。

## 说明

- 文章默认在本地 `src/content/blog/` 写；GitHub 的 `blogs` 仓库只作为可选同步源。
- 公开页面不展示邮箱；联系方式使用 GitHub / Codeberg。Giscus 仍为空，评论区不会显示。
- 看板娘素材来源与许可见下方「素材与许可」；公开部署前请自行确认授权。
- 按钮音效来自 `dsh-whale-widget`（MIT）。


## 素材与许可

- **小深 / dafish**：来自 [dsh-whale-widget](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget) 的 `DSniang1.png` / `DSniang02.png`，该插件以 **MIT** 许可发布，Copyright (c) 2026 MeteorNOX。完整许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- **小千 / qwen**：`kanbangniang.jpg` 来源于网络公开/开源插画，仅作个人站点看板娘；版权归原作者，若作者要求补充署名或下架请联系站长。
- **头像**：`touxiang.jpg` 由站长提供。
- **音效**：`public/audio/dafish-press.mp3` / `dafish-release.mp3` 来自 `dsh-whale-widget`（MIT，Copyright (c) 2026 MeteorNOX）。
- **代码**：MIT；文章内容默认 CC BY-NC-SA 4.0。
