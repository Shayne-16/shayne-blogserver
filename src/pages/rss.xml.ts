import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { SITE, SITE_URL } from '@/config';
import { getPosts, postHref } from '@/lib/posts';

export const GET: APIRoute = async (context) => {
  const posts = await getPosts();

  return rss({
    title: SITE.title,
    description: SITE.description,
    site: context.site ?? SITE_URL,
    items: posts.map((post) => ({
      title: post.data.title,
      pubDate: post.data.pubDate,
      description: post.data.description,
      link: postHref(post),
      categories: post.data.tags,
      author: SITE.author.name,
    })),
    customData: `<language>zh-CN</language><copyright>© ${new Date().getFullYear()} ${SITE.author.name}</copyright>`,
  });
};
