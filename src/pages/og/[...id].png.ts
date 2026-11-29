import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { APIRoute, GetStaticPaths } from 'astro';
import { SITE, SITE_URL } from '@/config';
import { getPosts, type Post } from '@/lib/posts';

/**
 * 构建时为每篇文章生成 1200×630 的社交分享图。
 * 中文字体依赖构建机器的 fontconfig（本地开发机通常都有），失败时回退到默认 OG 图。
 */
export const getStaticPaths: GetStaticPaths = async () => {
  const posts = await getPosts();
  return posts.map((post) => ({
    params: { id: post.id },
    props: { post },
  }));
};

const escapeXml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&apos;',
    };
    return map[char] ?? char;
  });

/** 按「中文一字、英文一词」粗略折行 */
function wrapText(text: string, maxUnits: number, maxLines: number): string[] {
  const tokens = text.match(/[A-Za-z0-9][A-Za-z0-9.+#_-]*|\s+|[\s\S]/gu) ?? [];
  const measure = (token: string) =>
    /^[A-Za-z0-9]/.test(token) ? token.length * 0.56 : token.length;

  const lines: string[] = [];
  let line = '';
  let width = 0;

  for (const token of tokens) {
    const tokenWidth = measure(token);
    if (line.trim() && width + tokenWidth > maxUnits) {
      lines.push(line.trim());
      line = '';
      width = 0;
      if (token.trim() === '') continue;
    }
    line += token;
    width += tokenWidth;
  }
  if (line.trim()) lines.push(line.trim());

  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/\s+$/, '')}…`;
    return kept;
  }
  return lines;
}

const formatDate = (date: Date) =>
  `${date.getUTCFullYear()}.${String(date.getUTCMonth() + 1).padStart(2, '0')}.${String(
    date.getUTCDate(),
  ).padStart(2, '0')}`;

export const GET: APIRoute = async ({ props }) => {
  const { post } = props as { post: Post };

  const titleLines = wrapText(post.data.title, 14, 3);
  const descLines = wrapText(post.data.description, 30, 2);
  const kicker = `${post.data.series ?? post.data.tags[0] ?? '随笔'} · ${formatDate(post.data.pubDate)}`;
  const siteHost = SITE_URL.replace(/^https?:\/\//, '');

  const titleSvg = titleLines
    .map(
      (line, index) =>
        `<tspan x="88" dy="${index === 0 ? 0 : 70}">${escapeXml(line)}</tspan>`,
    )
    .join('');

  const descSvg = descLines
    .map((line, index) => `<tspan x="88" dy="${index === 0 ? 0 : 34}">${escapeXml(line)}</tspan>`)
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#050e18"/>
        <stop offset="1" stop-color="#0a1c2e"/>
      </linearGradient>
      <pattern id="grid" width="60" height="60" patternUnits="userSpaceOnUse">
        <path d="M60 0H0V60" fill="none" stroke="#78aeff" stroke-opacity="0.06" stroke-width="1"/>
      </pattern>
    </defs>
    <rect width="1200" height="630" fill="url(#bg)"/>
    <rect width="1200" height="630" fill="url(#grid)"/>
    <circle cx="1120" cy="92" r="196" fill="#2b5fa8" opacity="0.92"/>
    <circle cx="1120" cy="92" r="252" fill="none" stroke="#9cc6ff" stroke-opacity="0.18"/>
    <rect x="88" y="62" width="46" height="46" fill="#78aeff"/>
    <text x="111" y="95" font-family="Noto Serif CJK SC, serif" font-size="30" fill="#04101d" text-anchor="middle">时</text>
    <text x="150" y="95" font-family="monospace" font-size="15" letter-spacing="4" fill="#8da3bb">SHIHAN BLOG</text>

    <text x="88" y="190" font-family="monospace" font-size="15" letter-spacing="3.5" fill="#6f87a0">${escapeXml(kicker.toUpperCase())}</text>

    <text x="88" y="286" font-family="Noto Serif CJK SC, Songti SC, SimSun, PingFang SC, serif" font-size="56" font-weight="600" fill="#e8f1fb">${titleSvg}</text>

    <text x="88" y="${286 + (titleLines.length - 1) * 70 + 66}" font-family="Noto Sans CJK SC, PingFang SC, Microsoft YaHei, sans-serif" font-size="24" fill="#8da3bb">${descSvg}</text>

    <path d="M88 ${548} H420" stroke="#78aeff" stroke-width="2"/>
    <text x="88" y="590" font-family="monospace" font-size="14" letter-spacing="3" fill="#6f87a0">${escapeXml(siteHost)}</text>
    <text x="1112" y="590" font-family="monospace" font-size="14" letter-spacing="2" fill="#6f6a61" text-anchor="end">${escapeXml(SITE.title)} · 个人博客</text>
  </svg>`;

  try {
    const image = await sharp(Buffer.from(svg), { density: 72 })
      .resize(1200, 630)
      .png({ quality: 92 })
      .toBuffer();

    return new Response(image, {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch (error) {
    console.warn(`[og] 生成分享图失败，使用默认图：${post.id}`, error);
    const fallback = await readFile(path.join(process.cwd(), 'public/og.png'));
    return new Response(fallback, {
      headers: { 'Content-Type': 'image/png' },
    });
  }
};
