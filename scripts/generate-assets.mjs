#!/usr/bin/env node
/**
 * 生成站点视觉素材：文章封面、OG 分享图、favicon、头像。
 * 用法：node scripts/generate-assets.mjs
 * 依赖：sharp（随 Astro 安装）
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const coversDir = path.join(root, 'src/assets/covers');
const publicDir = path.join(root, 'public');

const INK = '#e8f1fb';
const MUTED = '#8da3bb';
const FAINT = '#6f87a0';
const ACCENT = '#78aeff';
const DEEP = '#050e18';

/** 深蓝极简封面：冷色几何构成 */
const covers = [
  {
    name: 'astro',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#07131f"/>
          <stop offset="1" stop-color="#0a1e31"/>
        </linearGradient>
        <linearGradient id="orb" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#9cc6ff"/>
          <stop offset="1" stop-color="#2b5fa8"/>
        </linearGradient>
        <linearGradient id="arc" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stop-color="#78aeff" stop-opacity="0"/>
          <stop offset="0.5" stop-color="#78aeff" stop-opacity="0.85"/>
          <stop offset="1" stop-color="#78aeff" stop-opacity="0"/>
        </linearGradient>
        <pattern id="grid" width="80" height="80" patternUnits="userSpaceOnUse">
          <path d="M80 0H0V80" fill="none" stroke="#78aeff" stroke-opacity="0.07" stroke-width="1"/>
        </pattern>
      </defs>
      <rect width="1600" height="900" fill="url(#bg)"/>
      <rect width="1600" height="900" fill="url(#grid)"/>
      <circle cx="1170" cy="360" r="300" fill="url(#orb)"/>
      <circle cx="1170" cy="360" r="360" fill="none" stroke="#9cc6ff" stroke-opacity="0.24" stroke-width="1.5"/>
      <circle cx="1170" cy="360" r="435" fill="none" stroke="#9cc6ff" stroke-opacity="0.12" stroke-width="1"/>
      <path d="M-80 760 C 320 560, 720 940, 1180 690 S 1780 520, 1760 520" fill="none" stroke="url(#arc)" stroke-width="2"/>
      <path d="M-80 800 C 320 600, 720 980, 1180 730 S 1780 560, 1760 560" fill="none" stroke="#9cc6ff" stroke-opacity="0.1" stroke-width="1"/>
      <rect x="120" y="120" width="46" height="46" fill="none" stroke="${ACCENT}" stroke-width="2"/>
      <rect x="132" y="132" width="22" height="22" fill="${ACCENT}"/>
      <g fill="${MUTED}" opacity="0.75" font-family="monospace" font-size="17" letter-spacing="4">
        <text x="120" y="790">SHIHAN BLOG</text>
        <text x="120" y="818">NO. 001 / ASTRO</text>
      </g>
    </svg>`,
  },
  {
    name: 'server',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#04101b"/>
          <stop offset="1" stop-color="#081725"/>
        </linearGradient>
        <radialGradient id="glow" cx="0.78" cy="0.32" r="0.55">
          <stop offset="0" stop-color="#78aeff" stop-opacity="0.3"/>
          <stop offset="1" stop-color="#78aeff" stop-opacity="0"/>
        </radialGradient>
        <pattern id="dots" width="44" height="44" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.4" fill="#9cc6ff" fill-opacity="0.16"/>
        </pattern>
      </defs>
      <rect width="1600" height="900" fill="url(#bg)"/>
      <rect width="1600" height="900" fill="url(#dots)"/>
      <rect width="1600" height="900" fill="url(#glow)"/>
      <g fill="none" stroke="#9cc6ff">
        <circle cx="1240" cy="290" r="210" stroke-opacity="0.16"/>
        <circle cx="1240" cy="290" r="150" stroke-opacity="0.28"/>
        <circle cx="1240" cy="290" r="88" stroke-opacity="0.46"/>
        <path d="M160 660 H720 L840 540 H1440" stroke="#78aeff" stroke-opacity="0.55" stroke-width="1.5"/>
        <path d="M160 720 H600 L760 560 H1440" stroke="#9cc6ff" stroke-opacity="0.14"/>
        <path d="M1240 80 V 500" stroke="#9cc6ff" stroke-opacity="0.1"/>
      </g>
      <g fill="#78aeff">
        <circle cx="1240" cy="290" r="9"/>
        <circle cx="840" cy="540" r="5"/>
        <circle cx="720" cy="660" r="5"/>
        <circle cx="600" cy="720" r="4" fill="#dff0ff" fill-opacity="0.55"/>
      </g>
      <g fill="${MUTED}" opacity="0.75" font-family="monospace" font-size="17" letter-spacing="4">
        <text x="120" y="790">DEPLOY LOG</text>
        <text x="120" y="818">2 vCPU / 2 GB / UBUNTU 22.04</text>
      </g>
    </svg>`,
  },
  {
    name: 'reading',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#071521"/>
          <stop offset="1" stop-color="#0c2338"/>
        </linearGradient>
        <linearGradient id="leaf" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#5d8fc4"/>
          <stop offset="1" stop-color="#2b4f78"/>
        </linearGradient>
      </defs>
      <rect width="1600" height="900" fill="url(#bg)"/>
      <g transform="rotate(-6 800 450)">
        <rect x="250" y="230" width="520" height="700" fill="#9cc6ff" opacity="0.12"/>
        <rect x="300" y="200" width="520" height="700" fill="#c9defb" opacity="0.2"/>
        <rect x="350" y="170" width="520" height="700" fill="#eef6ff" opacity="0.94"/>
        <g stroke="#0a1a2b" stroke-opacity="0.2" stroke-width="1.5">
          <path d="M400 280 H810"/>
          <path d="M400 330 H760"/>
          <path d="M400 380 H800"/>
          <path d="M400 430 H720"/>
          <path d="M400 520 H790"/>
          <path d="M400 570 H700"/>
          <path d="M400 620 H780"/>
        </g>
        <path d="M400 250 H560" stroke="${ACCENT}" stroke-width="6"/>
      </g>
      <path d="M1110 620 C 1150 430, 1290 330, 1440 300 C 1390 470, 1270 590, 1110 620 Z" fill="url(#leaf)"/>
      <path d="M1110 620 C 1200 520, 1300 430, 1440 300" fill="none" stroke="#eef6ff" stroke-opacity="0.3" stroke-width="2"/>
      <path d="M1170 500 C 1130 470, 1080 470, 1040 500" fill="none" stroke="#78aeff" stroke-width="2" stroke-opacity="0.55"/>
      <g fill="${MUTED}" opacity="0.75" font-family="monospace" font-size="17" letter-spacing="4">
        <text x="120" y="790">READING LOG</text>
        <text x="120" y="818">SLOW DOWN, LOOK CLOSER</text>
      </g>
    </svg>`,
  },
];

const ogSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#050e18"/>
  <circle cx="1010" cy="160" r="260" fill="#2b5fa8" opacity="0.9"/>
  <circle cx="1010" cy="160" r="320" fill="none" stroke="#9cc6ff" stroke-opacity="0.16"/>
  <rect x="88" y="86" width="44" height="44" fill="${ACCENT}"/>
  <text x="100" y="119" font-family="Noto Serif CJK SC" font-size="30" fill="${DEEP}" text-anchor="middle">时</text>
  <text x="88" y="330" font-family="Noto Serif CJK SC" font-size="106" font-weight="600" fill="${INK}" letter-spacing="6">时寒blog</text>
  <text x="92" y="396" font-family="Noto Sans CJK SC" font-size="26" fill="${MUTED}" letter-spacing="2">写点代码，也写点字。</text>
  <path d="M92 456 H520" stroke="${ACCENT}" stroke-width="2"/>
  <text x="92" y="510" font-family="monospace" font-size="18" fill="${MUTED}" letter-spacing="5">SHIHAN BLOG / PERSONAL BLOG</text>
  <text x="92" y="566" font-family="monospace" font-size="16" fill="${FAINT}" letter-spacing="3">WRITTEN SLOWLY, READ SLOWLY.</text>
</svg>`;

const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="10" fill="#0a1725"/>
  <rect x="8" y="8" width="48" height="48" rx="3" fill="none" stroke="#78aeff" stroke-opacity="0.7" stroke-width="1.5"/>
  <text x="32" y="45" font-family="Noto Serif CJK SC, serif" font-size="34" font-weight="600" fill="#e8f1fb" text-anchor="middle">时</text>
</svg>`;

async function main() {
  await mkdir(coversDir, { recursive: true });
  await mkdir(publicDir, { recursive: true });

  for (const cover of covers) {
    const out = path.join(coversDir, `${cover.name}.png`);
    await sharp(Buffer.from(cover.svg), { density: 72 }).resize(1600, 900).png({ quality: 92 }).toFile(out);
    console.log('cover  →', path.relative(root, out));
  }

  await sharp(Buffer.from(ogSvg), { density: 72 }).resize(1200, 630).png({ quality: 92 }).toFile(path.join(publicDir, 'og.png'));
  console.log('og     → public/og.png');

  await writeFile(path.join(publicDir, 'favicon.svg'), faviconSvg);
  await sharp(Buffer.from(faviconSvg), { density: 384 }).resize(180, 180).png().toFile(path.join(publicDir, 'apple-touch-icon.png'));
  await sharp(Buffer.from(faviconSvg), { density: 384 }).resize(192, 192).png().toFile(path.join(publicDir, 'icon-192.png'));
  console.log('icons  → public/favicon.svg, apple-touch-icon.png, icon-192.png');


  // 细颗粒纹理，由 CSS 以低透明度平铺
  const size = 128;
  const pixels = Buffer.alloc(size * size);
  for (let i = 0; i < size * size; i += 1) {
    pixels[i] = 110 + Math.floor(Math.random() * 90);
  }
  await sharp(pixels, { raw: { width: size, height: size, channels: 1 } })
    .png({ compressionLevel: 9, palette: true })
    .toFile(path.join(publicDir, 'noise.png'));
  console.log('noise  → public/noise.png');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
