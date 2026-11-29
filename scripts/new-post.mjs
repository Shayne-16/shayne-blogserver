#!/usr/bin/env node
/**
 * 新建一篇文章。
 * 用法：npm run new -- my-post-slug "文章标题"
 */
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const [slug, ...titleParts] = process.argv.slice(2);
const title = titleParts.join(' ').trim();

if (!slug) {
  console.error('用法: npm run new -- <slug> "<标题>"');
  console.error('例如: npm run new -- hello-world "你好，世界"');
  process.exit(1);
}

if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
  console.error('slug 只能包含小写字母、数字和连字符，例如 my-first-post。');
  process.exit(1);
}

const dir = path.join(root, 'src/content/blog');
const file = path.join(dir, `${slug}.md`);

try {
  await access(file);
  console.error(`文章已存在: ${path.relative(root, file)}`);
  process.exit(1);
} catch {
  // 不存在才继续
}

const now = new Date();
const date = [
  now.getFullYear(),
  String(now.getMonth() + 1).padStart(2, '0'),
  String(now.getDate()).padStart(2, '0'),
].join('-');

const escapeYaml = (value) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

const template = `---
title: "${escapeYaml(title || slug)}"
description: "一句话说明这篇文章要讲什么。"
pubDate: ${date}
tags:
  - 随笔
draft: true
---

在这里开始写正文。

## 第一个小节

写完之后，把 frontmatter 里的 \`draft: true\` 改成 \`false\`，文章就会出现在站点上。
`;

await mkdir(dir, { recursive: true });
await writeFile(file, template, 'utf8');

console.log(`已创建 ${path.relative(root, file)}`);
console.log('提示: 默认是草稿，发布前把 draft 改为 false。');
