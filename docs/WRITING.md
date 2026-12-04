# 在本地写文章

不需要每次打开 GitHub。推荐直接在本机用 VS Code / Obsidian / Typora 写 Markdown，然后一条命令发布。

## 新建文章

```bash
cd /path/to/blog-server
npm run new -- my-post "文章标题"
```

会在 `src/content/blog/my-post.md` 生成草稿，默认：

```yaml
draft: true
```

写完后把 `draft` 改成 `false`，或者直接在构建前改。

## 写正文

- 文件位置：`src/content/blog/<slug>.md`
- slug 只能用小写字母、数字、连字符
- 支持 GFM：表格、任务列表、删除线、脚注、代码块
- 数学公式：`$...$` 和 `$$...$$` 会由 KaTeX 渲染

### 图片

推荐把图片放在 `src/assets/`，Markdown 里用相对路径引用，构建时 Astro 会自动优化并生成 `srcset`：

```markdown
![说明](../../assets/example.png)
```

如果只是临时图片，也可以放 `public/uploads/`，用 `/uploads/example.png` 引用；这种方式不会经过 Astro 优化，也不会自动剥 EXIF。

> 不要把带定位/相机信息的原图直接放 `public/`；优先放 `src/assets/`。

## 本地预览

```bash
npm run dev
```

打开终端提示的本地地址；保存 Markdown 会自动刷新。

## 发布

```bash
npm run build
npm run deploy:ecs
```

`deploy:ecs` 会重新构建并上传到服务器，不需要 GitHub。

## 可选：继续用 GitHub 博客仓库

原来的 `Shayne-16/blogs` 同步仍然保留，但**不再是 build 的默认步骤**，避免覆盖你本地文章：

```bash
npm run sync
```

- 它只更新 `scripts/sync-blogs.mjs` 里 `overrides` 配置过的文章
- `npm run build` 不会自动同步
- 本地新文章不会被 sync 删除
- 如果你不再用 GitHub，直接忽略这条命令即可

## 备份建议

本地 Markdown 就是源文件。至少保留一份站点仓库的私有 Git 备份；不想用 GitHub 也可以：

```bash
git add .
git commit -m "post: ..."
# 可选：推到私有远端
```

不要把 `.env.deploy.local`、带个人信息的图片或 token 提交进去。
