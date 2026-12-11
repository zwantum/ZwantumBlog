import React, { useEffect, useState } from 'react';
import { Post, Tag } from '@zwantum/blog-types';
import { useBlog } from '../context/BlogProvider';
import { useBlogPosts, useBlogSettings } from '../hooks/useBlogData';
import { BlogGrid } from './base/BlogGrid';

export interface BlogTagArchiveProps {
  tagSlug: string;
  basePath?: string;
  columns?: 1 | 2 | 3 | 4;
  onPostClick?: (post: Post) => void;
  className?: string;
}

export const BlogTagArchive: React.FC<BlogTagArchiveProps> = ({
  tagSlug,
  basePath,
  columns = 3,
  onPostClick,
  className = '',
}) => {
  const blog = useBlog();
  const { settings } = useBlogSettings();
  const [tag, setTag] = useState<Tag | null>(null);
  const { posts, loading } = useBlogPosts({ tagSlug, limit: 24 });

  const resolvedBasePath = (basePath || settings?.basePath || '/blog').replace(/\/+$/, '');

  useEffect(() => {
    if (!tagSlug) return;
    blog.tags
      .getBySlug(tagSlug)
      .then(setTag)
      .catch(() => setTag(null));
  }, [blog, tagSlug]);

  return (
    <section className={`zw-blog-tag-archive ${className}`} style={{ maxWidth: '1200px', margin: '0 auto', padding: '32px 16px' }}>
      <header style={{ marginBottom: '32px', paddingBottom: '20px', borderBottom: '1px solid #e2e8f0' }}>
        <div style={{ fontSize: '12px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#64748b', marginBottom: '6px' }}>
          Tag Archive
        </div>
        <h1 style={{ fontSize: 'clamp(1.75rem, 3.5vw, 2.25rem)', fontWeight: 800, color: '#0f172a', margin: '0 0 8px 0' }}>
          #{tag?.name || tagSlug}
        </h1>
        {tag?.description && (
          <p style={{ fontSize: '1rem', color: '#475569', margin: '0 0 8px 0', maxWidth: '720px', lineHeight: 1.6 }}>
            {tag.description}
          </p>
        )}
        <div style={{ fontSize: '13px', color: '#64748b' }}>
          {loading ? 'Loading articles...' : `${posts.length} ${posts.length === 1 ? 'article' : 'articles'} found`}
        </div>
      </header>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '48px 20px', color: '#64748b' }}>Loading articles...</div>
      ) : (
        <BlogGrid posts={posts} basePath={resolvedBasePath} columns={columns} onPostClick={onPostClick} />
      )}
    </section>
  );
};
