import { Post, PostFilterInput, PaginationParams, BlogConfig, PaginatedResult } from '@zwantum/blog-types';
import { BlogClient } from '@zwantum/blog-core';
import { generatePostMetadata as buildMetadata, generateArticleSchema } from '@zwantum/blog-seo';

export async function getPost(slug: string, client: BlogClient): Promise<Post | null> {
  return client.posts.getBySlug(slug);
}

export async function getPosts(
  filters: PostFilterInput & PaginationParams,
  client: BlogClient
): Promise<PaginatedResult<Post>> {
  return client.posts.list({
    status: 'published',
    ...filters,
  });
}

export async function getBlogMetadata(
  slug: string,
  client: BlogClient,
  configOverride?: BlogConfig
) {
  const post = await client.posts.getBySlug(slug);
  if (!post) {
    return {
      title: 'Post Not Found',
      description: 'The requested blog post could not be found.',
    };
  }

  const config = configOverride || client.config;
  const meta = buildMetadata(post, config);

  return {
    title: meta.title,
    description: meta.description,
    alternates: {
      canonical: meta.canonical,
      types: meta.alternates?.types,
    },
    robots: meta.robots,
    openGraph: meta.openGraph
      ? {
          title: meta.openGraph.title,
          description: meta.openGraph.description,
          url: meta.openGraph.url,
          siteName: meta.openGraph.siteName,
          type: 'article',
          publishedTime: meta.openGraph.publishedTime,
          modifiedTime: meta.openGraph.modifiedTime,
          authors: meta.openGraph.authors,
          tags: meta.openGraph.tags,
          images: meta.openGraph.images.map((img) => ({
            url: img.url,
            alt: img.alt,
            width: img.width,
            height: img.height,
          })),
        }
      : undefined,
    twitter: meta.twitter
      ? {
          card: meta.twitter.card,
          title: meta.twitter.title,
          description: meta.twitter.description,
          images: meta.twitter.images,
          creator: meta.twitter.creator,
        }
      : undefined,
  };
}

export async function getBlogSchema(
  slug: string,
  client: BlogClient,
  configOverride?: BlogConfig
): Promise<Record<string, unknown> | null> {
  const post = await client.posts.getBySlug(slug);
  if (!post) return null;

  return generateArticleSchema(post, configOverride || client.config);
}

export async function getPostsByTag(
  tagSlug: string,
  client: BlogClient,
  params?: PaginationParams
): Promise<{ tag: Awaited<ReturnType<BlogClient['tags']['getBySlug']>>; posts: PaginatedResult<Post> }> {
  const [tag, posts] = await Promise.all([
    client.tags.getBySlug(tagSlug),
    client.posts.list({
      status: 'published',
      tagSlug,
      ...params,
    }),
  ]);
  return { tag, posts };
}

export async function getTagMetadata(tagSlug: string, client: BlogClient) {
  const tag = await client.tags.getBySlug(tagSlug);
  if (!tag) {
    return {
      title: `Tag: ${tagSlug}`,
      description: `Articles tagged with ${tagSlug}.`,
    };
  }
  return {
    title: tag.seo_title || `#${tag.name} — Articles`,
    description: tag.seo_description || tag.description || `Browse all articles tagged with ${tag.name}.`,
    robots: tag.robots || (tag.no_index ? 'noindex,follow' : 'index,follow'),
    alternates: tag.canonical_url ? { canonical: tag.canonical_url } : undefined,
  };
}
