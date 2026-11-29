import type { APIRoute } from 'astro';
import { getPosts, postHref, stripMarkdown } from '@/lib/posts';

/**
 * 构建时生成搜索索引，浏览器端按需拉取。
 * 不做分词，直接对中英文做子串匹配 —— 对个人博客体量足够，且中文无需额外依赖。
 */
export const GET: APIRoute = async () => {
  const posts = await getPosts();

  const index = posts.map((post) => ({
    title: post.data.title,
    description: post.data.description,
    url: postHref(post),
    date: post.data.pubDate.toISOString(),
    tags: post.data.tags,
    text: stripMarkdown(post.body ?? '').slice(0, 12000),
  }));

  return new Response(JSON.stringify(index), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
};
