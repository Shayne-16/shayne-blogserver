#!/usr/bin/env node
/**
 * 从 GitHub 的博客仓库同步 Markdown 到 src/content/blog。
 *
 * - 不读服务器文件；图片按 GitHub API 的 blob 下载，校验后重编码为 WebP
 * - 只清理自己上次生成的文件，不动手写文章
 * - 默认严格模式；`--soft` 供 prebuild 使用，网络失败时保留已有缓存
 *
 * 用法：
 *   npm run sync
 *   npm run sync -- --soft
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const CONTENT_DIR = path.join(ROOT, 'src/content/blog');
const PUBLIC_DIR = path.join(ROOT, 'public');
const MANIFEST = path.join(CONTENT_DIR, '.synced.json');
const REPO = process.env.BLOG_REPO || 'Shayne-16/blogs';
const BRANCH = process.env.BLOG_BRANCH || 'main';
const TOKEN = process.env.GITHUB_TOKEN || process.env.BLOGS_TOKEN || '';
const SOFT = process.argv.includes('--soft');

const headers = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'shihan-blog-sync',
  ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
};

const api = `https://api.github.com/repos/${REPO}`;

/** 每篇文章的展示配置。没有配置的文件会从首个标题推断。 */
const overrides = {
  'solution.md': {
    slug: 'segment-head-method',
    title: '段头法解决 01 串问题',
    description: '用段头法把 01 串翻转的边界情况整理成 O(1) 的局部更新，附完整 C++ 实现。',
    tags: ['算法', '题解', 'C++'],
    series: '算法题解',
    featured: true,
  },
  '隔位采集.md': {
    slug: 'ge-wei-cai-ji',
    title: '隔位采集',
    description: '相邻资源点不能同时选择时，如何用动态规划同时维护最大价值和最少的资源点数量。',
    tags: ['算法', '动态规划', 'C++'],
    series: '算法题解',
    featured: false,
  },
};

async function json(url) {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}`);
  return res.json();
}

async function blobText(sha) {
  const data = await json(`${api}/git/blobs/${sha}`);
  if (data.encoding !== 'base64') throw new Error(`Unsupported blob encoding for ${sha}`);
  return Buffer.from(data.content, 'base64');
}

async function commitDate(filePath) {
  try {
    const commits = await json(`${api}/commits?path=${encodeURIComponent(filePath)}&per_page=1`);
    const iso = commits?.[0]?.commit?.committer?.date;
    return iso ? iso.slice(0, 10) : null;
  } catch {
    return null;
  }
}

function cleanTitle(value) {
  return value.replace(/[*_`#]/g, '').replace(/\s+/g, ' ').trim();
}

function inferTitle(markdown, fallback) {
  const match = markdown.match(/^#{1,2}\s+(.+)$/m);
  return match ? cleanTitle(match[1]) : fallback.replace(/\.md$/i, '');
}

function stripLeadingTitle(markdown) {
  return markdown.replace(/^\uFEFF/, '').replace(/^#{1,2}\s+.+\r?\n?/, '').trimStart();
}

function inferDescription(markdown, fallback) {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const sentence = plain.split(/(?<=[。！？.!?])\s/)[0] ?? plain;
  return (sentence || fallback).slice(0, 120);
}

function yamlString(value) {
  return JSON.stringify(value);
}

function safeSlug(input) {
  return input
    .replace(/\.md$/i, '')
    .normalize('NFKD')
    .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase() || 'post';
}

async function downloadImage(entry, slug) {
  const ext = path.extname(entry.path).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'].includes(ext)) return null;
  const buffer = await blobText(entry.sha);
  if (buffer.byteLength > 12 * 1024 * 1024) throw new Error(`Image too large: ${entry.path}`);
  const meta = await sharp(buffer).metadata();
  if (!meta.format || !['png', 'jpeg', 'webp', 'gif', 'avif'].includes(meta.format)) {
    throw new Error(`Unsupported image: ${entry.path}`);
  }
  const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
  const rel = `/blog-assets/${slug}/${hash}.webp`;
  const out = path.join(PUBLIC_DIR, rel.replace(/^\//, ''));
  await mkdir(path.dirname(out), { recursive: true });
  await sharp(buffer)
    .rotate()
    .resize({ width: 1600, withoutEnlargement: true })
    .webp({ quality: 86, alphaQuality: 100 })
    .toFile(out);
  return rel;
}

async function rewriteImages(markdown, slug, treeByPath) {
  const jobs = new Map();
  const resolve = (src) => {
    if (!src || /^(https?:)?\/\//i.test(src) || src.startsWith('data:')) return null;
    const clean = decodeURIComponent(src.split(/[?#]/)[0]).replace(/^\.\//, '');
    return treeByPath.get(clean) ?? treeByPath.get(path.posix.normalize(clean));
  };
  const markdownImage = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  for (const match of markdown.matchAll(markdownImage)) {
    const entry = resolve(match[2]);
    if (entry) jobs.set(match[2], await downloadImage(entry, slug));
  }
  const htmlImage = /(<img\b[^>]*?\bsrc=["'])([^"']+)(["'])/gi;
  for (const match of markdown.matchAll(htmlImage)) {
    const entry = resolve(match[2]);
    if (entry) jobs.set(match[2], await downloadImage(entry, slug));
  }
  let output = markdown;
  for (const [from, to] of jobs) {
    if (to) output = output.split(from).join(to);
  }
  return output;
}

async function main() {
  const previous = await readFile(MANIFEST, 'utf8').then(JSON.parse).catch(() => ({ files: [], assets: [] }));
  const tree = await json(`${api}/git/trees/${encodeURIComponent(BRANCH)}?recursive=1`);
  const treeByPath = new Map(tree.tree.filter((item) => item.type === 'blob').map((item) => [item.path, item]));
  const posts = tree.tree
    .filter((item) => item.type === 'blob' && /\.md$/i.test(item.path) && !/^readme\.md$/i.test(item.path))
    .filter((item) => !item.path.startsWith('.github/'));

  if (!posts.length) throw new Error('No markdown posts found');

  const generated = [];
  const assets = [];
  for (const entry of posts) {
    const config = overrides[entry.path] ?? {};
    const raw = (await blobText(entry.sha)).toString('utf8');
    const slug = config.slug || safeSlug(entry.path);
    const title = config.title || inferTitle(raw, path.basename(entry.path));
    const description = config.description || inferDescription(raw, title);
    const pubDate = await commitDate(entry.path);
    const body = await rewriteImages(stripLeadingTitle(raw), slug, treeByPath);
    const frontmatter = [
      '---',
      `title: ${yamlString(title)}`,
      `description: ${yamlString(description)}`,
      `pubDate: ${yamlString(pubDate ?? new Date().toISOString().slice(0, 10))}`,
      `tags: ${JSON.stringify(config.tags ?? ['随笔'])}`,
      `series: ${yamlString(config.series ?? '随笔')}`,
      `featured: ${config.featured ? 'true' : 'false'}`,
      '---',
      '',
    ].join('\n');
    const file = path.join(CONTENT_DIR, `${slug}.md`);
    await writeFile(file, `${frontmatter}${body}\n`, 'utf8');
    generated.push(`${slug}.md`);
    for (const match of body.matchAll(/!\[[^\]]*\]\((\/blog-assets\/[^)]+)\)/g)) assets.push(match[1]);
    console.log(`sync ${entry.path} -> ${slug}.md`);
  }

  // 清理上次同步、但本次不再存在的文件与图片
  for (const file of previous.files ?? []) {
    if (!generated.includes(file)) await rm(path.join(CONTENT_DIR, file), { force: true });
  }
  for (const asset of previous.assets ?? []) {
    if (!assets.includes(asset)) await rm(path.join(PUBLIC_DIR, asset.replace(/^\//, '')), { force: true });
  }
  await writeFile(MANIFEST, `${JSON.stringify({ repo: REPO, files: generated, assets }, null, 2)}\n`);
  console.log(`synced ${generated.length} post(s) from ${REPO}`);
}

main().catch((error) => {
  console.error(`[blog-sync] ${error.message}`);
  if (!SOFT) process.exitCode = 1;
});
