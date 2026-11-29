import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'blog'>;

export interface TagInfo {
  name: string;
  count: number;
  posts: Post[];
}

export interface ReadingStats {
  minutes: number;
  words: number;
}

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;

/** 按发布时间倒序、过滤草稿 */
export async function getPosts(options: { includeDrafts?: boolean } = {}): Promise<Post[]> {
  const posts = await getCollection('blog');
  return posts
    .filter((post) => options.includeDrafts || !post.data.draft)
    .sort((a, b) => b.data.pubDate.getTime() - a.data.pubDate.getTime());
}

export function postHref(post: Post): string {
  return `/blog/${post.id}/`;
}

export function tagHref(tag: string): string {
  return `/tags/${encodeURIComponent(tag)}/`;
}

/**
 * 2026.11.18
 * 统一用 UTC 读取日期：Frontmatter 里的 `2026-11-18` 会被解析为 UTC 零点，
 * 用本地时区格式化可能在部分时区显示成前一天。
 */
export function formatDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

/** 2026 年 11 月 18 日 */
export function formatDateLong(date: Date): string {
  return `${date.getUTCFullYear()} 年 ${date.getUTCMonth() + 1} 月 ${date.getUTCDate()} 日`;
}

/** 2026-11-18T00:00:00.000Z（用于 datetime 属性） */
export function toISO(date: Date): string {
  return date.toISOString();
}

/** 中英混排的字数与阅读时长估算 */
export function readingStats(body: string | undefined): ReadingStats {
  const text = stripMarkdown(body ?? '');
  const cjk = text.match(CJK)?.length ?? 0;
  const latin = text.replace(CJK, ' ').match(/[A-Za-z0-9][A-Za-z0-9'’.-]*/g)?.length ?? 0;
  const words = cjk + latin;
  const minutes = Math.max(1, Math.round(cjk / 380 + latin / 220));
  return { minutes, words };
}

/** 粗略地把 Markdown 转成纯文本，用于搜索索引与摘要 */
export function stripMarkdown(markdown: string): string {
  return markdown
    .replace(/^---[\s\S]*?---/, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/\|/g, ' ')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 摘要：优先 description，否则取正文首段 */
export function excerpt(post: Post, length = 110): string {
  if (post.data.description) return post.data.description;
  const text = stripMarkdown(post.body ?? '');
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

/** 按标签聚合，按文章数降序 */
export function collectTags(posts: Post[]): TagInfo[] {
  const map = new Map<string, Post[]>();
  for (const post of posts) {
    for (const tag of post.data.tags) {
      const list = map.get(tag) ?? [];
      list.push(post);
      map.set(tag, list);
    }
  }
  return [...map.entries()]
    .map(([name, list]) => ({ name, count: list.length, posts: list }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
}

/** 按年份归档，年份倒序、文章倒序 */
export function groupByYear(posts: Post[]): Array<{ year: number; posts: Post[] }> {
  const map = new Map<number, Post[]>();
  for (const post of posts) {
    const year = post.data.pubDate.getUTCFullYear();
    const list = map.get(year) ?? [];
    list.push(post);
    map.set(year, list);
  }
  return [...map.entries()]
    .map(([year, list]) => ({
      year,
      posts: list.sort((a, b) => b.data.pubDate.getTime() - a.data.pubDate.getTime()),
    }))
    .sort((a, b) => b.year - a.year);
}

/** 同系列文章（按时间正序，像连载一样阅读） */
export function seriesOf(post: Post, posts: Post[]): Post[] {
  if (!post.data.series) return [];
  return posts
    .filter((item) => item.data.series === post.data.series)
    .sort((a, b) => a.data.pubDate.getTime() - b.data.pubDate.getTime());
}

/** 相关文章：标签重合度优先，最多 3 篇 */
export function relatedPosts(post: Post, posts: Post[], limit = 3): Post[] {
  const tags = new Set(post.data.tags);
  return posts
    .filter((item) => item.id !== post.id)
    .map((item) => ({
      item,
      score: item.data.tags.filter((tag) => tags.has(tag)).length,
    }))
    .filter(({ score }) => score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.item.data.pubDate.getTime() - a.item.data.pubDate.getTime(),
    )
    .slice(0, limit)
    .map(({ item }) => item);
}

/** 上一篇 / 下一篇（按时间顺序） */
export function adjacentPosts(
  post: Post,
  posts: Post[],
): { prev: Post | undefined; next: Post | undefined } {
  const index = posts.findIndex((item) => item.id === post.id);
  if (index === -1) return { prev: undefined, next: undefined };
  return {
    // 更新的一篇 / 更早的一篇
    prev: index > 0 ? posts[index - 1] : undefined,
    next: index < posts.length - 1 ? posts[index + 1] : undefined,
  };
}
