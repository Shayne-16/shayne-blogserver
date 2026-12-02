/**
 * 站点配置：这里是最常用的修改入口。
 * 改完保存，`npm run dev` 会自动刷新。
 */

const rawSite = import.meta.env.SITE ?? 'https://example.com';

/** 去掉结尾斜杠，避免拼接出双斜杠 */
export const SITE_URL = rawSite.replace(/\/+$/, '');

export const SITE = {
  /** 中文站名，出现在页头、标题与 RSS 中 */
  title: '时寒blog',
  /** 英文小字标识 */
  titleEn: 'Shayne\'s blog',
  /** 一句话副标题 */
  tagline: '写点代码，也写点字。',
  description:
    '时寒（Shayne）的个人博客：技术文章、工具分享与一些记录。',
  author: {
    name: '时寒',
    englishName: 'Shayne',
    role: '软件工程在读 / 技术爱好者',
    bio: '软件工程在读，喜欢研究底层技术、前端和各种工具，偶尔写点东西。',
    avatar: '/avatar.webp',
  },
  lang: 'zh-CN',
  locale: 'zh_CN',
  /** 默认社交分享图，放在 public/ 下 */
  ogImage: '/og.png',
  /** 页脚版权声明的年份起点 */
  since: 2026,
  license: 'CC BY-NC-SA 4.0',

  nav: [
    { label: '文章', href: '/', match: ['/', '/blog'] },
    { label: '标签', href: '/tags/', match: ['/tags'] },
    { label: '归档', href: '/archive/', match: ['/archive'] },
    { label: '关于', href: '/about/', match: ['/about'] },
  ],

  socials: [
    { label: 'GitHub', href: 'https://github.com/Shayne-16', icon: 'github' },
    { label: 'Codeberg', href: 'https://codeberg.org/Shihang', icon: 'codeberg' },
    { label: 'RSS', href: '/rss.xml', icon: 'rss' },
  ],

  /**
   * Giscus 评论（基于 GitHub Discussions，静态站点无需后端）
   * 1. 在 GitHub 仓库安装 giscus App：https://github.com/apps/giscus
   * 2. 打开 https://giscus.app，填入仓库并选择 Discussion 分类
   * 3. 把生成的 repo / repoId / category / categoryId 填到下面
   * 四项都填好之后，评论区才会显示。
   */
  giscus: {
    repo: '',
    repoId: '',
    category: '',
    categoryId: '',
    mapping: 'pathname',
    strict: '0',
    reactionsEnabled: '1',
    emitMetadata: '0',
    inputPosition: 'top',
    lang: 'zh-CN',
  },

  footerNote: '记录技术，也记录生活。',
} as const;

export type SocialIcon = (typeof SITE.socials)[number]['icon'];
