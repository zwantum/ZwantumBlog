-- ============================================================================
-- Migration 015: Incremental Updates (Media Indexes, Tag Deduplication,
-- Date Range Filtering, and Default Featured Image Setting)
-- Idempotent: Safe to run on both existing and fresh databases.
-- ============================================================================

-- 1. Unique indexes on blog_media for URL auto-registration and conflict-safe uploads
CREATE UNIQUE INDEX IF NOT EXISTS blog_media_url_idx ON blog_media(url);
CREATE UNIQUE INDEX IF NOT EXISTS blog_media_storage_path_idx ON blog_media(storage_path);

-- 2. Tag name case-insensitive index for fast tag deduplication
CREATE INDEX IF NOT EXISTS idx_blog_tags_name_lower ON blog_tags(LOWER(name));

-- 3. Post created_at index for Date Range filtering on drafts/unpublished posts
CREATE INDEX IF NOT EXISTS idx_blog_posts_created_at ON blog_posts(created_at DESC);

-- 4. Ensure featured_image_caption column exists on blog_posts
ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS featured_image_caption TEXT;

-- 5. Backfill defaultFeaturedImage in blog_settings without overwriting existing settings
INSERT INTO blog_settings (key, value, description)
VALUES (
    'general',
    '{"defaultFeaturedImage": ""}'::jsonb,
    'General blog module configuration'
)
ON CONFLICT (key) DO UPDATE SET
    value = '{"defaultFeaturedImage": ""}'::jsonb || blog_settings.value;
