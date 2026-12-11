import { describe, it, expect, vi } from 'vitest';
import { MemoryDatabaseAdapter, SupabaseDatabaseAdapter } from '../src';

describe('Post Filters - MemoryDatabaseAdapter', () => {
  it('filters posts by status, categoryId, authorId, search, and dateFrom/dateTo', async () => {
    const db = new MemoryDatabaseAdapter(false);

    const cat1 = await db.createCategory({ name: 'Architectural Vastu', slug: 'architectural-vastu' });
    const cat2 = await db.createCategory({ name: 'Interior Design', slug: 'interior-design' });

    const auth1 = await db.createAuthor({ name: 'Dr. Aarav Sharma', slug: 'aarav-sharma' });
    const auth2 = await db.createAuthor({ name: 'Meera Kapoor', slug: 'meera-kapoor' });

    const p1 = await db.createPost({
      title: 'The Five Elements In Modern Residential Architecture',
      slug: 'five-elements-modern-residential-architecture',
      excerpt: 'Exploring balance in architecture',
      content: { type: 'doc', content: [] },
      status: 'published',
      author_id: auth1.id,
      category_ids: [cat1.id],
      published_at: '2026-10-12T10:00:00.000Z',
    });

    const p2 = await db.createPost({
      title: 'Minimalist Living Room Colors',
      slug: 'minimalist-living-room-colors',
      excerpt: 'Warm tones for calm interiors',
      content: { type: 'doc', content: [] },
      status: 'draft',
      author_id: auth2.id,
      category_ids: [cat2.id],
    });

    await db.createPost({
      title: 'Trashed Old Article',
      slug: 'trashed-old-article',
      content: { type: 'doc', content: [] },
      status: 'trash',
      author_id: auth1.id,
      category_ids: [cat1.id],
    });

    // Category filter by ID
    const byCat = await db.getPosts({ categoryId: cat1.id });
    expect(byCat.data.map((p) => p.id)).toEqual([p1.id]);

    // Author filter by ID
    const byAuthor = await db.getPosts({ authorId: auth2.id });
    expect(byAuthor.data.map((p) => p.id)).toEqual([p2.id]);

    // Search by slug
    const bySlug = await db.getPosts({ search: 'minimalist-living' });
    expect(bySlug.data.map((p) => p.id)).toEqual([p2.id]);

    // Status trash without includeTrashed
    const trashed = await db.getPosts({ status: 'trash' });
    expect(trashed.total).toBe(1);
    expect(trashed.data[0].status).toBe('trash');

    // Date range filter
    const inRange = await db.getPosts({ dateFrom: '2026-10-10', dateTo: '2026-10-15' });
    expect(inRange.data.map((p) => p.id)).toEqual([p1.id]);

    const outOfRange = await db.getPosts({ dateFrom: '2026-10-01', dateTo: '2026-10-05' });
    expect(outOfRange.data).toHaveLength(0);
  });
});

describe('Post Filters - SupabaseDatabaseAdapter', () => {
  it('applies categoryId, authorId, status, search, and date range filters to Supabase queries', async () => {
    const calls: Array<{ method: string; args: any[] }> = [];

    const createQueryBuilder = (resultData: any[] = [], count = 0) => {
      const builder: any = {
        select: vi.fn((...args) => {
          calls.push({ method: 'select', args });
          return builder;
        }),
        eq: vi.fn((...args) => {
          calls.push({ method: 'eq', args });
          return builder;
        }),
        neq: vi.fn((...args) => {
          calls.push({ method: 'neq', args });
          return builder;
        }),
        is: vi.fn((...args) => {
          calls.push({ method: 'is', args });
          return builder;
        }),
        in: vi.fn((...args) => {
          calls.push({ method: 'in', args });
          return builder;
        }),
        or: vi.fn((...args) => {
          calls.push({ method: 'or', args });
          return builder;
        }),
        order: vi.fn((...args) => {
          calls.push({ method: 'order', args });
          return builder;
        }),
        range: vi.fn(async (...args) => {
          calls.push({ method: 'range', args });
          return { data: resultData, count, error: null };
        }),
        limit: vi.fn(() => builder),
        maybeSingle: vi.fn(async () => ({ data: null, error: null })),
      };
      return builder;
    };

    const catUuid = '11111111-1111-4111-8111-111111111111';
    const authUuid = '22222222-2222-4222-8222-222222222222';
    const postUuid = '33333333-3333-4333-8333-333333333333';

    const mockClient = {
      from: vi.fn((table: string) => {
        if (table === 'blog_post_categories') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(async () => ({
                data: [{ post_id: postUuid }],
                error: null,
              })),
            })),
          };
        }
        return createQueryBuilder([{ id: postUuid, title: 'Matched' }], 1);
      }),
    };

    const adapter = new SupabaseDatabaseAdapter(mockClient as any);
    const res = await adapter.getPosts({
      categoryId: catUuid,
      authorId: authUuid,
      status: 'published',
      search: 'vastu',
      dateFrom: '2026-10-01',
      dateTo: '2026-10-31',
    });

    expect(res.total).toBe(1);
    expect(calls.some((c) => c.method === 'in' && c.args[0] === 'id' && c.args[1].includes(postUuid))).toBe(true);
    expect(calls.some((c) => c.method === 'eq' && c.args[0] === 'author_id' && c.args[1] === authUuid)).toBe(true);
    expect(calls.some((c) => c.method === 'eq' && c.args[0] === 'status' && c.args[1] === 'published')).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.method === 'or' &&
          typeof c.args[0] === 'string' &&
          c.args[0].includes('title.ilike.%vastu%') &&
          c.args[0].includes('slug.ilike.%vastu%')
      )
    ).toBe(true);
    expect(
      calls.some(
        (c) => c.method === 'or' && typeof c.args[0] === 'string' && c.args[0].includes('published_at.gte.')
      )
    ).toBe(true);
    expect(
      calls.some(
        (c) => c.method === 'or' && typeof c.args[0] === 'string' && c.args[0].includes('published_at.lte.')
      )
    ).toBe(true);
  });
});
