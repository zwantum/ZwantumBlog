import { describe, it, expect, vi } from 'vitest';
import { createBlogClient, MemoryDatabaseAdapter, SupabaseDatabaseAdapter } from '../src';

describe('Tag Management & Deduplication', () => {
  it('reuses existing tag row across multiple articles and reflects tag updates on all articles', async () => {
    const db = new MemoryDatabaseAdapter(false);
    const client = createBlogClient({ db });

    // Add same tag in different casings via findOrCreate (simulating TagInput on 2 posts)
    const tagA = await client.tags.findOrCreate({ name: 'Energy Flow', slug: 'energy-flow' });
    const tagB = await client.tags.findOrCreate({ name: 'energy flow', slug: 'energy-flow' });
    const tagC = await client.tags.create({ name: 'ENERGY FLOW', slug: 'energy-flow' });

    expect(tagA.id).toBe(tagB.id);
    expect(tagA.id).toBe(tagC.id);

    const allTags = await client.tags.getAll();
    expect(allTags).toHaveLength(1);

    // Attach the same tag to 2 published articles
    const post1 = await client.posts.create({
      title: 'Article One',
      slug: 'article-one',
      content: { type: 'doc', content: [] },
      status: 'published',
      tag_ids: [tagA.id],
    });

    const post2 = await client.posts.create({
      title: 'Article Two',
      slug: 'article-two',
      content: { type: 'doc', content: [] },
      status: 'published',
      tag_ids: [tagB.id],
    });

    expect(post1.tags?.map((t) => t.id)).toEqual([tagA.id]);
    expect(post2.tags?.map((t) => t.id)).toEqual([tagA.id]);

    // Clicking tag on frontend: get all articles with that tag slug
    const byOldSlug = await client.posts.list({ status: 'published', tagSlug: 'energy-flow' });
    expect(byOldSlug.total).toBe(2);

    // Update tag name & slug from Tag Management
    await client.tags.update(tagA.id, {
      name: 'Vastu Energy Flow',
      slug: 'vastu-energy-flow',
    });

    // Both articles immediately reflect the updated tag name & slug
    const refreshed1 = await client.posts.getById(post1.id);
    const refreshed2 = await client.posts.getById(post2.id);
    expect(refreshed1?.tags?.[0].name).toBe('Vastu Energy Flow');
    expect(refreshed1?.tags?.[0].slug).toBe('vastu-energy-flow');
    expect(refreshed2?.tags?.[0].name).toBe('Vastu Energy Flow');
    expect(refreshed2?.tags?.[0].slug).toBe('vastu-energy-flow');

    // Frontend tag archive works with the updated slug
    const byNewSlug = await client.posts.list({ status: 'published', tagSlug: 'vastu-energy-flow' });
    expect(byNewSlug.total).toBe(2);
  });

  it('SupabaseDatabaseAdapter.createTag returns existing tag instead of inserting duplicate rows', async () => {
    const existingTag = {
      id: '44444444-4444-4444-8444-444444444444',
      name: 'Energy Flow',
      slug: 'energy-flow',
      post_count: 2,
    };

    const insertSpy = vi.fn();
    const mockClient = {
      from: vi.fn((table: string) => {
        if (table === 'blog_tags') {
          return {
            select: vi.fn(() => ({
              or: vi.fn(() => ({
                limit: vi.fn(async () => ({ data: [existingTag], error: null })),
              })),
            })),
            insert: insertSpy,
          };
        }
        return {};
      }),
    };

    const adapter = new SupabaseDatabaseAdapter(mockClient as any);
    const result = await adapter.createTag({ name: 'energy flow', slug: 'energy-flow' });

    expect(result.id).toBe(existingTag.id);
    expect(insertSpy).not.toHaveBeenCalled();
  });
});
