import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Post, PostStatus, Category, Author } from '@zwantum/blog-types';
import { BlogClient } from '@zwantum/blog-core';
import { toast } from '../components/Toast';
import { PostPreviewModal } from '../components/PostPreviewModal';
import {
  parseCsv,
  parseXlsx,
  parseJsonPosts,
  normalizeImportedPost,
  NormalizedImportPost,
  slugifyText,
  downloadSampleXlsxTemplate,
  downloadSampleJsonTemplate,
} from '../utils/bulkImport';

export interface PostListProps {
  client: BlogClient;
  onNavigateToNewPost?: () => void;
  onNavigateToEditPost?: (id: string) => void;
  siteUrl?: string;
  basePath?: string;
  className?: string;
}

export const PostList: React.FC<PostListProps> = ({
  client,
  onNavigateToNewPost,
  onNavigateToEditPost,
  siteUrl,
  basePath,
  className = '',
}) => {
  const [posts, setPosts] = useState<Post[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [authors, setAuthors] = useState<Author[]>([]);
  const [currentTab, setCurrentTab] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [selectedAuthor, setSelectedAuthor] = useState<string>('');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [showDatePicker, setShowDatePicker] = useState<boolean>(false);
  const datePickerRef = useRef<HTMLDivElement>(null);
  const [selectedPosts, setSelectedPosts] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [previewPost, setPreviewPost] = useState<Post | null>(null);
  const [defaultFeaturedImage, setDefaultFeaturedImage] = useState<string>('');
  const [liveBasePath, setLiveBasePath] = useState<string>(basePath || '/blog');

  // Bulk Import Modal State (Excel/CSV or JSON)
  const [importMode, setImportMode] = useState<'excel' | 'json' | null>(null);
  const [jsonInputTab, setJsonInputTab] = useState<'file' | 'paste'>('file');
  const [isDraggingImportFile, setIsDraggingImportFile] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importRawRecords, setImportRawRecords] = useState<Record<string, any>[]>([]);
  const [importJsonText, setImportJsonText] = useState('');
  const [importDefaultStatus, setImportDefaultStatus] = useState<PostStatus>('draft');
  const [importUseDefaultImage, setImportUseDefaultImage] = useState(true);
  const [importError, setImportError] = useState<string | null>(null);
  const [importingPosts, setImportingPosts] = useState(false);
  const [importProgress, setImportProgress] = useState<{ current: number; total: number } | null>(null);
  const importFileInputRef = useRef<HTMLInputElement>(null);
  const [liveSiteUrl, setLiveSiteUrl] = useState<string>(() => {
    if (siteUrl) return siteUrl;
    if (typeof window !== 'undefined' && window.location.origin) {
      return window.location.origin;
    }
    return '';
  });

  useEffect(() => {
    if (siteUrl) {
      setLiveSiteUrl(siteUrl);
    } else if (typeof window !== 'undefined' && window.location.origin) {
      setLiveSiteUrl(window.location.origin);
    }
  }, [siteUrl]);

  useEffect(() => {
    client.settings
      .get()
      .then((st) => {
        if (st?.defaultFeaturedImage) {
          setDefaultFeaturedImage(st.defaultFeaturedImage);
        }
        if (!basePath && st?.basePath) {
          setLiveBasePath(st.basePath.startsWith('/') ? st.basePath : `/${st.basePath}`);
        }
      })
      .catch(() => {});
    if (basePath) {
      setLiveBasePath(basePath.startsWith('/') ? basePath : `/${basePath}`);
    }
  }, [client, basePath]);

  // Bulk Edit Modal State
  const [showBulkEditModal, setShowBulkEditModal] = useState(false);
  const [bulkCategoryIds, setBulkCategoryIds] = useState<string[]>([]);
  const [bulkCategoryMode, setBulkCategoryMode] = useState<'add' | 'replace'>('add');
  const [bulkTagsInput, setBulkTagsInput] = useState('');
  const [bulkTagMode, setBulkTagMode] = useState<'add' | 'replace'>('add');
  const [bulkAuthorId, setBulkAuthorId] = useState('');
  const [bulkStatus, setBulkStatus] = useState('');

  // Real Database Tab Counts
  const [tabCounts, setTabCounts] = useState({
    all: 0,
    published: 0,
    draft: 0,
    scheduled: 0,
    archived: 0,
    trash: 0,
  });

  // Custom Confirmation Popup Modal (no browser alerts)
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    postId: string;
    postTitle: string;
    isPermanent: boolean;
  } | null>(null);

  // Category Badge Colors
  const getCategoryBadgeStyle = (categoryName?: string) => {
    const cat = (categoryName || '').toLowerCase();
    if (cat.includes('architectural')) {
      return { background: '#fef9c3', color: '#b45309' };
    }
    if (cat.includes('office')) {
      return { background: '#eff6ff', color: '#2563eb' };
    }
    if (cat.includes('home')) {
      return { background: '#f5f3ff', color: '#7c3aed' };
    }
    if (cat.includes('lifestyle')) {
      return { background: '#f0fdf4', color: '#16a34a' };
    }
    if (cat.includes('interior')) {
      return { background: '#fff1f2', color: '#e11d48' };
    }
    if (cat.includes('wealth') || cat.includes('prosperity')) {
      return { background: '#eef2ff', color: '#4f46e5' };
    }
    if (cat.includes('education') || cat.includes('school')) {
      return { background: '#f0f9ff', color: '#0284c7' };
    }
    return { background: '#f1f5f9', color: '#475569' };
  };

  // Status Badge Colors
  const getStatusBadgeStyle = (status: string) => {
    switch (status.toLowerCase()) {
      case 'published':
        return { background: '#dcfce7', color: '#16a34a' };
      case 'draft':
        return { background: '#fef3c7', color: '#d97706' };
      case 'scheduled':
        return { background: '#f3e8ff', color: '#9333ea' };
      case 'archived':
        return { background: '#f1f5f9', color: '#64748b' };
      case 'trashed':
      case 'trash':
        return { background: '#fee2e2', color: '#dc2626' };
      default:
        return { background: '#f1f5f9', color: '#64748b' };
    }
  };

  // Author Initials Helper
  const getAuthorInitials = (name?: string) => {
    if (!name) return 'AU';
    const parts = name.trim().split(' ');
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  // Date Display Helper
  const formatDateDisplay = (dateStr?: string | null, status?: string) => {
    if (!dateStr || status === 'draft') {
      return { line1: '—', line2: 'Not published' };
    }
    try {
      const d = new Date(dateStr);
      const line1 = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      const line2 = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
      return { line1, line2 };
    } catch {
      return { line1: '—', line2: 'Not published' };
    }
  };

  // Fetch real counts for tabs
  const fetchTabCounts = useCallback(async () => {
    try {
      const allRes = await client.posts.list({ limit: 1000, includeTrashed: true });
      const allList = allRes.data || [];
      setTabCounts({
        all: allList.filter((p) => p.status !== 'trash').length,
        published: allList.filter((p) => p.status === 'published').length,
        draft: allList.filter((p) => p.status === 'draft').length,
        scheduled: allList.filter((p) => p.status === 'scheduled').length,
        archived: allList.filter((p) => p.status === 'archived').length,
        trash: allList.filter((p) => p.status === 'trash').length,
      });
    } catch (err) {
      console.error('Failed to load tab counts', err);
    }
  }, [client]);

  // Fetch posts based on current active tab & filters
  const fetchPosts = useCallback(async () => {
    setLoading(true);
    try {
      let statusParam: PostStatus | PostStatus[] | undefined = undefined;
      if (selectedStatus !== 'all') {
        statusParam = selectedStatus as PostStatus;
      } else if (currentTab !== 'all') {
        statusParam = currentTab as PostStatus;
      }

      const isTrashView = currentTab === 'trash' || selectedStatus === 'trash';

      const result = await client.posts.list({
        page,
        limit: itemsPerPage,
        status: statusParam,
        categoryId: selectedCategory || undefined,
        authorId: selectedAuthor || undefined,
        search: searchQuery.trim() || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        includeTrashed: isTrashView,
      });

      const loadedPosts = result.data || [];
      setPosts(loadedPosts);
      const count = result.total !== undefined ? result.total : loadedPosts.length;
      setTotalCount(count);
      setTotalPages(Math.max(1, Math.ceil(count / itemsPerPage)));
    } catch (err) {
      console.error('Failed to load posts', err);
      setPosts([]);
      setTotalCount(0);
      setTotalPages(1);
    } finally {
      setLoading(false);
    }
  }, [client, currentTab, selectedStatus, selectedCategory, selectedAuthor, searchQuery, dateFrom, dateTo, page, itemsPerPage]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (datePickerRef.current && !datePickerRef.current.contains(event.target as Node)) {
        setShowDatePicker(false);
      }
    };
    if (showDatePicker) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showDatePicker]);

  useEffect(() => {
    client.categories.getAll().then(setCategories).catch(() => {});
    client.authors.getAll().then(setAuthors).catch(() => {});
    fetchTabCounts();
  }, [client, fetchTabCounts]);

  useEffect(() => {
    fetchPosts();
  }, [fetchPosts]);

  const handleDuplicate = async (id: string) => {
    try {
      await client.posts.duplicate(id);
      fetchPosts();
      fetchTabCounts();
      toast.success('Post duplicated successfully.', 'Post Duplicated');
    } catch (err) {
      toast.error(`Failed to duplicate: ${err}`, 'Duplicate Error');
    }
  };

  // Opens Confirmation Popup Modal for moving to Trash
  const handleOpenTrashModal = (id: string, title: string) => {
    setConfirmModal({
      isOpen: true,
      postId: id,
      postTitle: title,
      isPermanent: false,
    });
  };

  // Opens Confirmation Popup Modal for Permanent Delete
  const handleOpenPermanentDeleteModal = (id: string, title: string) => {
    setConfirmModal({
      isOpen: true,
      postId: id,
      postTitle: title,
      isPermanent: true,
    });
  };

  // Execute confirmed action
  const executeConfirmAction = async () => {
    if (!confirmModal) return;
    const isPerm = confirmModal.isPermanent;
    try {
      await client.posts.delete(confirmModal.postId, confirmModal.isPermanent);
      setConfirmModal(null);
      fetchPosts();
      fetchTabCounts();
      if (isPerm) {
        toast.success('Post permanently deleted.', 'Deleted');
      } else {
        toast.info('Post moved to trash.', 'Moved to Trash');
      }
    } catch (err) {
      toast.error(`Failed to delete post: ${err}`, 'Delete Error');
    }
  };

  const handleRestore = async (id: string) => {
    try {
      await client.posts.restore(id);
      fetchPosts();
      fetchTabCounts();
      toast.success('Post restored from trash.', 'Restored');
    } catch (err) {
      toast.error(`Failed to restore post: ${err}`, 'Restore Error');
    }
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('');
    setSelectedAuthor('');
    setSelectedStatus('all');
    setDateFrom('');
    setDateTo('');
    setShowDatePicker(false);
    setCurrentTab('all');
    setPage(1);
  };

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedPosts(new Set(posts.map((p) => p.id)));
    } else {
      setSelectedPosts(new Set());
    }
  };

  const handleToggleSelectPost = (id: string) => {
    setSelectedPosts((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleBulkPublish = async () => {
    if (selectedPosts.size === 0) return;
    setBulkLoading(true);
    try {
      await Promise.all(
        Array.from(selectedPosts).map((id) => client.posts.update(id, { status: 'published' }))
      );
      toast.success(`${selectedPosts.size} posts published successfully!`, 'Bulk Update');
      setSelectedPosts(new Set());
      fetchPosts();
      fetchTabCounts();
    } catch (err) {
      toast.error(`Failed to publish selected posts: ${err}`, 'Bulk Update Failed');
    } finally {
      setBulkLoading(false);
    }
  };

  const handleBulkDraft = async () => {
    if (selectedPosts.size === 0) return;
    setBulkLoading(true);
    try {
      await Promise.all(
        Array.from(selectedPosts).map((id) => client.posts.update(id, { status: 'draft' }))
      );
      toast.info(`${selectedPosts.size} posts moved to drafts.`, 'Bulk Update');
      setSelectedPosts(new Set());
      fetchPosts();
      fetchTabCounts();
    } catch (err) {
      toast.error(`Failed to update selected posts: ${err}`, 'Bulk Update Failed');
    } finally {
      setBulkLoading(false);
    }
  };

  const handleBulkTrash = async () => {
    if (selectedPosts.size === 0) return;
    if (!window.confirm(`Move ${selectedPosts.size} selected posts to trash?`)) return;
    setBulkLoading(true);
    try {
      await Promise.all(
        Array.from(selectedPosts).map((id) => client.posts.delete(id, false))
      );
      toast.info(`${selectedPosts.size} posts moved to trash.`, 'Moved to Trash');
      setSelectedPosts(new Set());
      fetchPosts();
      fetchTabCounts();
    } catch (err) {
      toast.error(`Failed to trash selected posts: ${err}`, 'Bulk Trash Failed');
    } finally {
      setBulkLoading(false);
    }
  };

  const handleBulkRestore = async () => {
    if (selectedPosts.size === 0) return;
    setBulkLoading(true);
    try {
      await Promise.all(
        Array.from(selectedPosts).map((id) => client.posts.restore(id))
      );
      toast.success(`${selectedPosts.size} posts restored from trash!`, 'Restored');
      setSelectedPosts(new Set());
      fetchPosts();
      fetchTabCounts();
    } catch (err) {
      toast.error(`Failed to restore selected posts: ${err}`, 'Bulk Restore Failed');
    } finally {
      setBulkLoading(false);
    }
  };

  const handleBulkPermanentDelete = async () => {
    if (selectedPosts.size === 0) return;
    if (!window.confirm(`Permanently delete ${selectedPosts.size} selected posts? This action cannot be undone.`)) return;
    setBulkLoading(true);
    try {
      await Promise.all(
        Array.from(selectedPosts).map((id) => client.posts.delete(id, true))
      );
      toast.success(`${selectedPosts.size} posts permanently deleted.`, 'Deleted');
      setSelectedPosts(new Set());
      fetchPosts();
      fetchTabCounts();
    } catch (err) {
      toast.error(`Failed to permanently delete posts: ${err}`, 'Delete Failed');
    } finally {
      setBulkLoading(false);
    }
  };

  const handleDeselectAll = () => {
    setSelectedPosts(new Set());
  };

  const openBulkEditModal = () => {
    setBulkCategoryIds([]);
    setBulkCategoryMode('add');
    setBulkTagsInput('');
    setBulkTagMode('add');
    setBulkAuthorId('');
    setBulkStatus('');
    setShowBulkEditModal(true);
  };

  const handleApplyBulkEdit = async () => {
    if (selectedPosts.size === 0) return;

    const rawTagNames = bulkTagsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const hasCategories = bulkCategoryIds.length > 0;
    const hasTags = rawTagNames.length > 0;
    const hasAuthor = !!bulkAuthorId;
    const hasStatus = !!bulkStatus;

    if (!hasCategories && !hasTags && !hasAuthor && !hasStatus) {
      setShowBulkEditModal(false);
      return;
    }

    setBulkLoading(true);
    try {
      // Resolve tags once via findOrCreate so no duplicate tag rows are created
      let resolvedTagIds: string[] = [];
      if (hasTags) {
        const tagPromises = rawTagNames.map((name) => {
          const slug = name
            .toLowerCase()
            .trim()
            .replace(/[^\w\s-]/g, '')
            .replace(/[\s_-]+/g, '-')
            .replace(/^-+|-+$/g, '');
          return client.tags.findOrCreate({ name, slug: slug || name.toLowerCase() });
        });
        const resolvedTags = await Promise.all(tagPromises);
        resolvedTagIds = resolvedTags.map((t) => t.id);
      }

      await Promise.all(
        Array.from(selectedPosts).map(async (id) => {
          const existing = posts.find((p) => p.id === id) || (await client.posts.getById(id));
          const payload: Record<string, any> = {};

          if (hasCategories) {
            if (bulkCategoryMode === 'replace') {
              payload.category_ids = bulkCategoryIds;
            } else {
              const existingCatIds = (existing?.categories || []).map((c) => c.id);
              payload.category_ids = Array.from(new Set([...existingCatIds, ...bulkCategoryIds]));
            }
          }

          if (hasTags) {
            if (bulkTagMode === 'replace') {
              payload.tag_ids = resolvedTagIds;
            } else {
              const existingTagIds = (existing?.tags || []).map((t) => t.id);
              payload.tag_ids = Array.from(new Set([...existingTagIds, ...resolvedTagIds]));
            }
          }

          if (hasAuthor) {
            payload.author_id = bulkAuthorId;
          }

          if (hasStatus) {
            payload.status = bulkStatus as PostStatus;
          }

          await client.posts.update(id, payload);
        })
      );

      toast.success(`Updated ${selectedPosts.size} ${selectedPosts.size === 1 ? 'article' : 'articles'} successfully!`, 'Bulk Edit Complete');
      setShowBulkEditModal(false);
      setSelectedPosts(new Set());
      fetchPosts();
      fetchTabCounts();
    } catch (err) {
      toast.error(`Bulk edit failed: ${err}`, 'Bulk Edit Failed');
    } finally {
      setBulkLoading(false);
    }
  };

  const openImportModal = (mode: 'excel' | 'json') => {
    setImportMode(mode);
    setJsonInputTab('file');
    setIsDraggingImportFile(false);
    setImportFileName('');
    setImportRawRecords([]);
    setImportJsonText('');
    setImportError(null);
    setImportProgress(null);
    setImportDefaultStatus('draft');
    setImportUseDefaultImage(true);
  };

  const processImportFile = async (file: File) => {
    setImportError(null);
    setImportFileName(file.name);
    try {
      const lowerName = file.name.toLowerCase();
      if (importMode === 'excel') {
        if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
          const buf = await file.arrayBuffer();
          const rows = await parseXlsx(buf);
          if (rows.length === 0) throw new Error('No rows found in Excel sheet.');
          setImportRawRecords(rows);
        } else {
          const text = await file.text();
          const rows = parseCsv(text);
          if (rows.length === 0) throw new Error('No rows found in CSV file.');
          setImportRawRecords(rows);
        }
      } else {
        const text = await file.text();
        setImportJsonText(text);
        const rows = parseJsonPosts(text);
        if (rows.length === 0) throw new Error('No posts found in JSON file.');
        setImportRawRecords(rows);
      }
    } catch (err: any) {
      setImportError(err?.message || String(err));
      setImportRawRecords([]);
    }
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processImportFile(file);
    if (importFileInputRef.current) importFileInputRef.current.value = '';
  };

  const handleParsePastedJson = (text: string) => {
    setImportJsonText(text);
    setImportError(null);
    if (!text.trim()) {
      setImportRawRecords([]);
      return;
    }
    try {
      const rows = parseJsonPosts(text);
      setImportRawRecords(rows);
    } catch (err: any) {
      setImportError(err?.message || 'Invalid JSON format.');
      setImportRawRecords([]);
    }
  };

  const parsedImportPreview: NormalizedImportPost[] = importRawRecords
    .map((r) => normalizeImportedPost(r, importDefaultStatus))
    .filter((item): item is NormalizedImportPost => !!item);

  const handleExecuteBulkImport = async () => {
    if (parsedImportPreview.length === 0) return;
    setImportingPosts(true);
    setImportError(null);
    setImportProgress({ current: 0, total: parsedImportPreview.length });

    try {
      // Cache categories and tags to avoid duplicate creations across rows
      const categoryCache = new Map<string, string>();
      for (const c of categories) {
        categoryCache.set(c.name.trim().toLowerCase(), c.id);
        categoryCache.set(c.slug.trim().toLowerCase(), c.id);
      }

      const tagCache = new Map<string, string>();
      let createdCount = 0;

      for (let i = 0; i < parsedImportPreview.length; i++) {
        const item = parsedImportPreview[i];
        setImportProgress({ current: i + 1, total: parsedImportPreview.length });

        // Resolve or create categories
        const categoryIds: string[] = [];
        for (const catName of item.categoryNames) {
          const key = catName.trim().toLowerCase();
          const slugKey = slugifyText(catName);
          let catId = categoryCache.get(key) || categoryCache.get(slugKey);
          if (!catId) {
            const createdCat = await client.categories.create({
              name: catName.trim(),
              slug: slugKey || key,
            });
            catId = createdCat.id;
            categoryCache.set(key, catId);
            categoryCache.set(createdCat.slug.toLowerCase(), catId);
          }
          if (!categoryIds.includes(catId)) categoryIds.push(catId);
        }

        // Resolve or create tags via findOrCreate
        const tagIds: string[] = [];
        for (const tName of item.tagNames) {
          const key = tName.trim().toLowerCase();
          const slugKey = slugifyText(tName);
          let tagId = tagCache.get(key) || tagCache.get(slugKey);
          if (!tagId) {
            const resolvedTag = await client.tags.findOrCreate({
              name: tName.trim(),
              slug: slugKey || key,
            });
            tagId = resolvedTag.id;
            tagCache.set(key, tagId);
            tagCache.set(resolvedTag.slug.toLowerCase(), tagId);
          }
          if (!tagIds.includes(tagId)) tagIds.push(tagId);
        }

        // Match author by name or slug
        let matchedAuthorId: string | null = null;
        if (item.authorName) {
          const needle = item.authorName.trim().toLowerCase();
          const foundAuthor = authors.find(
            (a) =>
              a.name.trim().toLowerCase() === needle ||
              a.slug.trim().toLowerCase() === needle ||
              (a.email && a.email.trim().toLowerCase() === needle)
          );
          if (foundAuthor) matchedAuthorId = foundAuthor.id;
        }

        const resolvedImageUrl =
          item.featuredImageUrl ||
          (importUseDefaultImage && defaultFeaturedImage ? defaultFeaturedImage : undefined);

        await client.posts.create({
          title: item.title,
          slug: item.slug,
          excerpt: item.excerpt,
          content: item.content,
          content_html: item.content_html,
          status: item.status,
          is_featured: item.isFeatured ?? false,
          published_at: item.publishedAt || undefined,
          author_id: matchedAuthorId,
          category_ids: categoryIds,
          tag_ids: tagIds,
          featured_image: resolvedImageUrl
            ? ({
                url: resolvedImageUrl,
                alt_text: item.title,
                title: item.title,
                caption: item.featuredImageCaption || '',
              } as any)
            : undefined,
          featured_image_caption: item.featuredImageCaption || null,
          seo:
            item.metaTitle || item.metaDescription || item.focusKeyword
              ? {
                  meta_title: item.metaTitle || item.title,
                  meta_description: item.metaDescription || item.excerpt || '',
                  focus_keyword: item.focusKeyword || null,
                }
              : undefined,
        } as any);

        createdCount++;
      }

      toast.success(`Successfully imported ${createdCount} ${createdCount === 1 ? 'post' : 'posts'}!`, 'Bulk Import Complete');
      setImportMode(null);
      setImportRawRecords([]);
      setImportJsonText('');
      client.categories.getAll().then(setCategories).catch(() => {});
      fetchPosts();
      fetchTabCounts();
    } catch (err: any) {
      setImportError(`Import failed: ${err?.message || String(err)}`);
    } finally {
      setImportingPosts(false);
      setImportProgress(null);
    }
  };

  // Dynamic real tab definitions
  const statusTabs = [
    { key: 'all', label: 'All', count: tabCounts.all },
    { key: 'published', label: 'Published', count: tabCounts.published },
    { key: 'draft', label: 'Drafts', count: tabCounts.draft },
    { key: 'scheduled', label: 'Scheduled', count: tabCounts.scheduled },
    { key: 'archived', label: 'Archived', count: tabCounts.archived },
    { key: 'trash', label: 'Trash', count: tabCounts.trash },
  ];

  // Dynamic real page numbers generator
  const renderPageButtons = () => {
    const pages: (number | string)[] = [];
    if (totalPages <= 5) {
      for (let i = 1; i <= totalPages; i++) {
        pages.push(i);
      }
    } else {
      pages.push(1);
      if (page > 3) pages.push('...');
      const start = Math.max(2, page - 1);
      const end = Math.min(totalPages - 1, page + 1);
      for (let i = start; i <= end; i++) {
        pages.push(i);
      }
      if (page < totalPages - 2) pages.push('...');
      pages.push(totalPages);
    }
    return pages;
  };

  return (
    <div className={`zw-admin-container ${className}`} style={{ width: '100%', margin: 0 }}>
      {/* 1. Top Header Area: Title & "+ Add New Post" Button */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontSize: '1.65rem', fontWeight: 600, color: '#0f172a', margin: '0 0 4px 0', letterSpacing: '-0.02em' }}>
            Posts
          </h1>
          <p style={{ margin: 0, fontSize: '13px', color: '#64748b', fontWeight: 400 }}>
            Create, manage and publish your blog content.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => openImportModal('excel')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '9px 15px',
              borderRadius: '8px',
              background: '#ffffff',
              color: '#0f172a',
              border: '1px solid #e2e8f0',
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
              boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
              transition: 'all 0.15s ease',
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
              <polyline points="14 2 14 8 20 8" />
              <path d="M8 13h2" />
              <path d="M8 17h2" />
              <path d="M14 13h2" />
              <path d="M14 17h2" />
            </svg>
            <span>Bulk Excel Import</span>
          </button>

          <button
            type="button"
            onClick={() => openImportModal('json')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '9px 15px',
              borderRadius: '8px',
              background: '#ffffff',
              color: '#0f172a',
              border: '1px solid #e2e8f0',
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
              boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
              transition: 'all 0.15s ease',
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#0284c7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
              <polyline points="14 2 14 8 20 8" />
              <path d="m10 13-2 2 2 2" />
              <path d="m14 17 2-2-2-2" />
            </svg>
            <span>Bulk JSON Import</span>
          </button>

          {onNavigateToNewPost && (
            <button
              type="button"
              onClick={onNavigateToNewPost}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '9px 18px',
                borderRadius: '8px',
                background: '#ffcc00',
                color: '#0f172a',
                border: 'none',
                fontWeight: 600,
                fontSize: '13.5px',
                cursor: 'pointer',
                boxShadow: '0 2px 8px rgba(255, 204, 0, 0.35)',
                transition: 'all 0.15s ease',
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>Add New Post</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Status Filter Tabs (Shows Real Live Counts) */}
      <div style={{ display: 'flex', gap: '28px', borderBottom: '1px solid #f1f5f9', marginBottom: '20px', overflowX: 'auto' }}>
        {statusTabs.map((tab) => {
          const isActive = currentTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setCurrentTab(tab.key);
                setSelectedStatus(tab.key);
                setPage(1);
              }}
              style={{
                background: 'transparent',
                border: 'none',
                borderBottom: isActive ? '2.5px solid #ffcc00' : '2.5px solid transparent',
                padding: '8px 4px 12px 4px',
                color: isActive ? '#0f172a' : '#64748b',
                fontWeight: isActive ? 600 : 400,
                fontSize: '13.5px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                whiteSpace: 'nowrap',
                transition: 'all 0.15s ease',
              }}
            >
              <span>{tab.label}</span>
              <span style={{ color: isActive ? '#0f172a' : '#94a3b8', fontSize: '13px' }}>({tab.count})</span>
            </button>
          );
        })}
      </div>

      {/* 3. Filters Control Bar (Search, Category, Author, Status, Date Range, Filter & Reset) */}
      <div
        style={{
          display: 'flex',
          gap: '12px',
          alignItems: 'center',
          marginBottom: '20px',
          flexWrap: 'wrap',
        }}
      >
        {/* Search Input */}
        <div style={{ position: 'relative', flex: '1 1 260px', minWidth: '240px' }}>
          <span style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', display: 'flex' }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </span>
          <input
            type="text"
            placeholder="Search posts by title, keyword, or slug..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(1);
                fetchPosts();
              }
            }}
            style={{
              width: '100%',
              padding: '9px 14px 9px 38px',
              borderRadius: '10px',
              border: '1px solid #e2e8f0',
              background: '#ffffff',
              fontSize: '13px',
              color: '#0f172a',
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {/* Category Dropdown (Clean SVG Chevron Icon) */}
        <div style={{ position: 'relative' }}>
          <select
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value);
              setPage(1);
            }}
            style={{
              padding: '9px 34px 9px 14px',
              borderRadius: '10px',
              border: '1px solid #e2e8f0',
              background: '#ffffff',
              fontSize: '13px',
              color: '#475569',
              outline: 'none',
              cursor: 'pointer',
              appearance: 'none',
            }}
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#64748b"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </div>

        {/* Author Dropdown (Clean SVG Chevron Icon) */}
        <div style={{ position: 'relative' }}>
          <select
            value={selectedAuthor}
            onChange={(e) => {
              setSelectedAuthor(e.target.value);
              setPage(1);
            }}
            style={{
              padding: '9px 34px 9px 14px',
              borderRadius: '10px',
              border: '1px solid #e2e8f0',
              background: '#ffffff',
              fontSize: '13px',
              color: '#475569',
              outline: 'none',
              cursor: 'pointer',
              appearance: 'none',
            }}
          >
            <option value="">All Authors</option>
            {authors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#64748b"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </div>

        {/* Status Dropdown (Clean SVG Chevron Icon) */}
        <div style={{ position: 'relative' }}>
          <select
            value={selectedStatus}
            onChange={(e) => {
              const nextStatus = e.target.value;
              setSelectedStatus(nextStatus);
              setCurrentTab(nextStatus);
              setPage(1);
            }}
            style={{
              padding: '9px 34px 9px 14px',
              borderRadius: '10px',
              border: '1px solid #e2e8f0',
              background: '#ffffff',
              fontSize: '13px',
              color: '#475569',
              outline: 'none',
              cursor: 'pointer',
              appearance: 'none',
            }}
          >
            <option value="all">All Status</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="scheduled">Scheduled</option>
            <option value="archived">Archived</option>
            <option value="trash">Trash</option>
          </select>
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#64748b"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </div>

        {/* Date Range Button & Popover */}
        <div ref={datePickerRef} style={{ position: 'relative' }}>
          <button
            type="button"
            onClick={() => setShowDatePicker((prev) => !prev)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '9px 14px',
              borderRadius: '10px',
              border: dateFrom || dateTo ? '1px solid #ffcc00' : '1px solid #e2e8f0',
              background: dateFrom || dateTo ? '#fffdf0' : '#ffffff',
              color: dateFrom || dateTo ? '#0f172a' : '#64748b',
              fontSize: '13px',
              fontWeight: dateFrom || dateTo ? 500 : 400,
              cursor: 'pointer',
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
              <line x1="16" y1="2" x2="16" y2="6" />
              <line x1="8" y1="2" x2="8" y2="6" />
              <line x1="3" y1="10" x2="21" y2="10" />
            </svg>
            <span>
              {dateFrom && dateTo
                ? `${dateFrom} → ${dateTo}`
                : dateFrom
                  ? `From ${dateFrom}`
                  : dateTo
                    ? `Until ${dateTo}`
                    : 'Select Date Range'}
            </span>
          </button>

          {showDatePicker && (
            <div
              style={{
                position: 'absolute',
                top: 'calc(100% + 8px)',
                right: 0,
                zIndex: 50,
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                boxShadow: '0 10px 25px rgba(15, 23, 42, 0.12)',
                padding: '16px',
                width: '270px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>
                  From Date
                </label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setPage(1);
                  }}
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '13px',
                    color: '#0f172a',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>
                  To Date
                </label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setPage(1);
                  }}
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '13px',
                    color: '#0f172a',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', paddingTop: '4px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                    setPage(1);
                  }}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    background: '#ffffff',
                    color: '#64748b',
                    fontSize: '12px',
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDatePicker(false);
                    setPage(1);
                  }}
                  style={{
                    padding: '6px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#ffcc00',
                    color: '#0f172a',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Apply
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Filter Action Button */}
        <button
          type="button"
          onClick={() => {
            setPage(1);
            fetchPosts();
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '9px 16px',
            borderRadius: '10px',
            border: 'none',
            background: '#ffcc00',
            color: '#0f172a',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
            boxShadow: '0 2px 8px rgba(255, 204, 0, 0.35)',
            transition: 'all 0.15s ease',
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
          </svg>
          <span>Filter</span>
        </button>

        {/* Reset Action Button */}
        <button
          type="button"
          onClick={handleResetFilters}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '9px 14px',
            borderRadius: '10px',
            border: '1px solid #e2e8f0',
            background: '#ffffff',
            color: '#475569',
            fontSize: '13px',
            fontWeight: 500,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
            <path d="M3 3v5h5" />
          </svg>
          <span>Reset</span>
        </button>
      </div>

      {/* Bulk Action Bar (Appears when posts are selected) */}
      {selectedPosts.size > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            padding: '12px 18px',
            marginBottom: '16px',
            borderRadius: '12px',
            background: '#fffdf0',
            border: '1px solid #ffcc00',
            boxShadow: '0 4px 14px rgba(255, 204, 0, 0.15)',
            transition: 'all 0.2s ease',
          }}
        >
          {/* Left: Selected count */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span
              style={{
                background: '#ffcc00',
                color: '#0f172a',
                fontWeight: 700,
                borderRadius: '999px',
                padding: '2px 9px',
                fontSize: '12px',
                lineHeight: '18px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {selectedPosts.size}
            </span>
            <span style={{ fontWeight: 600, color: '#0f172a', fontSize: '13px' }}>
              {selectedPosts.size === 1 ? 'post selected' : 'posts selected'}
            </span>
          </div>

          {/* Right: Bulk action buttons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {currentTab !== 'trash' ? (
              <>
                <button
                  type="button"
                  disabled={bulkLoading}
                  onClick={openBulkEditModal}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#ffcc00',
                    color: '#0f172a',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: bulkLoading ? 'not-allowed' : 'pointer',
                    boxShadow: '0 2px 6px rgba(255, 204, 0, 0.35)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="4" y1="21" x2="4" y2="14" />
                    <line x1="4" y1="10" x2="4" y2="3" />
                    <line x1="12" y1="21" x2="12" y2="12" />
                    <line x1="12" y1="8" x2="12" y2="3" />
                    <line x1="20" y1="21" x2="20" y2="16" />
                    <line x1="20" y1="12" x2="20" y2="3" />
                    <line x1="1" y1="14" x2="7" y2="14" />
                    <line x1="9" y1="8" x2="15" y2="8" />
                    <line x1="17" y1="16" x2="23" y2="16" />
                  </svg>
                  <span>Bulk Edit</span>
                </button>

                {posts.some((p) => selectedPosts.has(p.id) && p.status !== 'published') && (
                  <button
                    type="button"
                    disabled={bulkLoading}
                    onClick={handleBulkPublish}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 14px',
                      borderRadius: '8px',
                      border: '1px solid #bbf7d0',
                      background: '#f0fdf4',
                      color: '#16a34a',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: bulkLoading ? 'not-allowed' : 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>Publish</span>
                  </button>
                )}

                {posts.some((p) => selectedPosts.has(p.id) && p.status !== 'draft') && (
                  <button
                    type="button"
                    disabled={bulkLoading}
                    onClick={handleBulkDraft}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 14px',
                      borderRadius: '8px',
                      border: '1px solid #fef3c7',
                      background: '#fffbeb',
                      color: '#b45309',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: bulkLoading ? 'not-allowed' : 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <polyline points="14 2 14 8 20 8" />
                      <line x1="16" y1="13" x2="8" y2="13" />
                      <line x1="16" y1="17" x2="8" y2="17" />
                    </svg>
                    <span>Make Draft</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={bulkLoading}
                  onClick={handleBulkTrash}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 14px',
                    borderRadius: '8px',
                    border: '1px solid #fecaca',
                    background: '#fef2f2',
                    color: '#dc2626',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: bulkLoading ? 'not-allowed' : 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18" />
                    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                  </svg>
                  <span>Move to Trash</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={bulkLoading}
                  onClick={handleBulkRestore}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 14px',
                    borderRadius: '8px',
                    border: '1px solid #bbf7d0',
                    background: '#f0fdf4',
                    color: '#16a34a',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: bulkLoading ? 'not-allowed' : 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="1 4 1 10 7 10" />
                    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                  </svg>
                  <span>Restore Selected</span>
                </button>

                <button
                  type="button"
                  disabled={bulkLoading}
                  onClick={handleBulkPermanentDelete}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 14px',
                    borderRadius: '8px',
                    border: '1px solid #fecaca',
                    background: '#fef2f2',
                    color: '#dc2626',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: bulkLoading ? 'not-allowed' : 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18" />
                    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                    <line x1="10" y1="11" x2="10" y2="17" />
                    <line x1="14" y1="11" x2="14" y2="17" />
                  </svg>
                  <span>Delete Permanently</span>
                </button>
              </>
            )}

            <button
              type="button"
              disabled={bulkLoading}
              onClick={handleDeselectAll}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 14px',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
                background: '#ffffff',
                color: '#64748b',
                fontSize: '12.5px',
                fontWeight: 500,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <span>Deselect All</span>
            </button>
          </div>
        </div>
      )}

      {/* 4. Posts Data Table Card */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '16px',
          border: '1px solid #f1f5f9',
          boxShadow: '0 2px 10px rgba(0, 0, 0, 0.02)',
          overflow: 'hidden',
        }}
      >
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #f1f5f9', color: '#475569', fontSize: '12px', background: '#fafafa' }}>
                <th style={{ padding: '14px 16px', width: '36px' }}>
                  <input
                    type="checkbox"
                    onChange={handleSelectAll}
                    ref={(el) => {
                      if (el) el.indeterminate = selectedPosts.size > 0 && selectedPosts.size < posts.length;
                    }}
                    checked={posts.length > 0 && selectedPosts.size === posts.length}
                    style={{ cursor: 'pointer', borderRadius: '4px', accentColor: '#ffcc00' }}
                  />
                </th>
                <th style={{ padding: '14px 16px', fontWeight: 500 }}>Post</th>
                <th style={{ padding: '14px 16px', fontWeight: 500 }}>Category</th>
                <th style={{ padding: '14px 16px', fontWeight: 500 }}>Author</th>
                <th style={{ padding: '14px 16px', fontWeight: 500 }}>Status</th>
                <th style={{ padding: '14px 16px', fontWeight: 500 }}>Date ↓</th>
                <th style={{ padding: '14px 16px', fontWeight: 500, textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
                    Loading posts...
                  </td>
                </tr>
              ) : posts.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
                    No posts match your filters.
                  </td>
                </tr>
              ) : (
                posts.map((post: any) => {
                  const isChecked = selectedPosts.has(post.id);
                  const catName = post.categoryName || post.categories?.[0]?.name || 'General';
                  const catStyle = getCategoryBadgeStyle(catName);
                  const statusStyle = getStatusBadgeStyle(post.status);
                  const authorName = post.author?.name || 'Staff Author';
                  const authorInitials = getAuthorInitials(authorName);
                  const dateInfo = formatDateDisplay(post.published_at, post.status);
                  const thumb =
                    post.image ||
                    post.featured_image?.url ||
                    defaultFeaturedImage ||
                    'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=120&auto=format&fit=crop&q=80';

                  return (
                    <tr
                      key={post.id}
                      style={{
                        borderBottom: '1px solid #f8fafc',
                        background: isChecked ? '#fffdf0' : 'transparent',
                        transition: 'background 0.15s ease',
                      }}
                    >
                      {/* Checkbox */}
                      <td style={{ padding: '14px 16px' }}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleSelectPost(post.id)}
                          style={{ cursor: 'pointer', borderRadius: '4px', accentColor: '#ffcc00' }}
                        />
                      </td>

                      {/* Post Title & Slug */}
                      <td style={{ padding: '14px 16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                          <img
                            src={thumb}
                            alt=""
                            style={{
                              width: '44px',
                              height: '44px',
                              borderRadius: '8px',
                              objectFit: 'cover',
                              flexShrink: 0,
                              border: '1px solid #e2e8f0',
                            }}
                          />
                          <div>
                            <div
                              onClick={() => onNavigateToEditPost && onNavigateToEditPost(post.id)}
                              style={{
                                fontWeight: 500,
                                color: '#1e293b',
                                fontSize: '13.5px',
                                cursor: 'pointer',
                                lineHeight: 1.35,
                              }}
                            >
                              {post.title}
                            </div>
                            <div style={{ color: '#94a3b8', fontSize: '11.5px', marginTop: '2px', fontFamily: 'monospace' }}>
                              /{post.slug}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Category */}
                      <td style={{ padding: '14px 16px' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '4px 10px',
                            borderRadius: '12px',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            background: catStyle.background,
                            color: catStyle.color,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {catName}
                        </span>
                      </td>

                      {/* Author */}
                      <td style={{ padding: '14px 16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', whiteSpace: 'nowrap' }}>
                          <div
                            style={{
                              width: '26px',
                              height: '26px',
                              borderRadius: '50%',
                              background: '#f1f5f9',
                              color: '#475569',
                              fontSize: '10.5px',
                              fontWeight: 600,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            {authorInitials}
                          </div>
                          <span style={{ fontSize: '12.5px', color: '#475569', fontWeight: 400 }}>{authorName}</span>
                        </div>
                      </td>

                      {/* Status */}
                      <td style={{ padding: '14px 16px' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '4px 10px',
                            borderRadius: '20px',
                            fontSize: '11.5px',
                            fontWeight: 500,
                            background: statusStyle.background,
                            color: statusStyle.color,
                            textTransform: 'capitalize',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {post.status}
                        </span>
                      </td>

                      {/* Date */}
                      <td style={{ padding: '14px 16px', whiteSpace: 'nowrap' }}>
                        <div style={{ fontSize: '12px', color: '#0f172a', fontWeight: 500 }}>{dateInfo.line1}</div>
                        <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>{dateInfo.line2}</div>
                      </td>

                      {/* Actions: Edit, Duplicate, Trash */}
                      <td style={{ padding: '14px 16px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: '8px', justifyContent: 'flex-end' }}>
                          {currentTab === 'trash' || post.status === 'trashed' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleRestore(post.id)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '5px 10px',
                                  borderRadius: '6px',
                                  background: '#f0fdf4',
                                  border: '1px solid #bbf7d0',
                                  color: '#16a34a',
                                  fontSize: '11.5px',
                                  fontWeight: 500,
                                  cursor: 'pointer',
                                }}
                              >
                                Restore
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenPermanentDeleteModal(post.id, post.title)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '5px 10px',
                                  borderRadius: '6px',
                                  background: '#fef2f2',
                                  border: '1px solid #fee2e2',
                                  color: '#ef4444',
                                  fontSize: '11.5px',
                                  fontWeight: 500,
                                  cursor: 'pointer',
                                }}
                              >
                                Delete
                              </button>
                            </>
                          ) : (
                            <>
                              {/* View Post (Published) or Preview Post (Draft / Scheduled / Archived) */}
                              {post.status === 'published' ? (
                                <a
                                  href={`${liveSiteUrl.replace(/\/+$/, '')}${liveBasePath.startsWith('/') ? liveBasePath : `/${liveBasePath}`}/${post.slug}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="View published post in new tab"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    padding: '5px 10px',
                                    borderRadius: '6px',
                                    background: '#f0f9ff',
                                    border: '1px solid #bae6fd',
                                    color: '#0284c7',
                                    fontSize: '11.5px',
                                    fontWeight: 500,
                                    textDecoration: 'none',
                                    cursor: 'pointer',
                                    transition: 'all 0.1s ease',
                                  }}
                                >
                                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                    <polyline points="15 3 21 3 21 9" />
                                    <line x1="10" y1="14" x2="21" y2="3" />
                                  </svg>
                                  <span>View Post</span>
                                </a>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setPreviewPost(post)}
                                  title="Preview draft post"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    padding: '5px 10px',
                                    borderRadius: '6px',
                                    background: '#eef2ff',
                                    border: '1px solid #c7d2fe',
                                    color: '#4f46e5',
                                    fontSize: '11.5px',
                                    fontWeight: 500,
                                    cursor: 'pointer',
                                    transition: 'all 0.1s ease',
                                  }}
                                >
                                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                    <circle cx="12" cy="12" r="3" />
                                  </svg>
                                  <span>Preview Post</span>
                                </button>
                              )}

                              {/* Edit Button */}
                              {onNavigateToEditPost && (
                                <button
                                  type="button"
                                  onClick={() => onNavigateToEditPost(post.id)}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    padding: '5px 10px',
                                    borderRadius: '6px',
                                    background: '#fffdf0',
                                    border: '1px solid #fef08a',
                                    color: '#ca8a04',
                                    fontSize: '11.5px',
                                    fontWeight: 500,
                                    cursor: 'pointer',
                                    transition: 'all 0.1s ease',
                                  }}
                                >
                                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
                                  </svg>
                                  <span>Edit</span>
                                </button>
                              )}

                              {/* Duplicate Button */}
                              <button
                                type="button"
                                onClick={() => handleDuplicate(post.id)}
                                title="Duplicate as Draft"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '5px 10px',
                                  borderRadius: '6px',
                                  background: '#ffffff',
                                  border: '1px solid #e2e8f0',
                                  color: '#475569',
                                  fontSize: '11.5px',
                                  fontWeight: 500,
                                  cursor: 'pointer',
                                  transition: 'all 0.1s ease',
                                }}
                              >
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <rect width="13" height="13" x="9" y="9" rx="2" ry="2" />
                                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                                </svg>
                                <span>Duplicate</span>
                              </button>

                              {/* Trash Button: Triggers custom popup modal, no browser alert */}
                              <button
                                type="button"
                                onClick={() => handleOpenTrashModal(post.id, post.title)}
                                title="Move to Trash"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '5px 10px',
                                  borderRadius: '6px',
                                  background: '#fff1f2',
                                  border: '1px solid #ffe4e6',
                                  color: '#e11d48',
                                  fontSize: '11.5px',
                                  fontWeight: 500,
                                  cursor: 'pointer',
                                  transition: 'all 0.1s ease',
                                }}
                              >
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M3 6h18" />
                                  <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                                  <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                                </svg>
                                <span>Trash</span>
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* 5. Pagination & Footer (Real dynamic pages right after Show Per Page) */}
        <div
          style={{
            padding: '16px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTop: '1px solid #f1f5f9',
            fontSize: '12.5px',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          {/* Left Count */}
          <div style={{ color: '#64748b' }}>
            Showing {totalCount > 0 ? (page - 1) * itemsPerPage + 1 : 0} to {Math.min(page * itemsPerPage, totalCount)} of {totalCount} posts
          </div>

          {/* Right Section: Show Per Page Selector, followed by Pagination Buttons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            {/* Show per page selector */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#64748b' }}>
              <span>Show</span>
              <div style={{ position: 'relative' }}>
                <select
                  value={itemsPerPage}
                  onChange={(e) => {
                    const newLimit = Number(e.target.value);
                    setItemsPerPage(newLimit);
                    setPage(1);
                  }}
                  style={{
                    padding: '5px 26px 5px 10px',
                    borderRadius: '6px',
                    border: '1px solid #e2e8f0',
                    background: '#ffffff',
                    fontSize: '12.5px',
                    color: '#475569',
                    outline: 'none',
                    cursor: 'pointer',
                    appearance: 'none',
                  }}
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                </select>
                <svg
                  width="10"
                  height="10"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#64748b"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </div>
              <span>per page</span>
            </div>

            {/* Dynamic Page Buttons: only real pages */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              {/* Prev */}
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '6px',
                  border: '1px solid #e2e8f0',
                  background: '#ffffff',
                  color: page <= 1 ? '#cbd5e1' : '#64748b',
                  cursor: page <= 1 ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '12px',
                }}
              >
                ‹
              </button>

              {renderPageButtons().map((pItem, idx) => {
                if (pItem === '...') {
                  return (
                    <span key={`ellipsis-${idx}`} style={{ color: '#94a3b8', padding: '0 4px', fontSize: '12px' }}>
                      ...
                    </span>
                  );
                }
                const pNum = pItem as number;
                const isCurrent = page === pNum;
                return (
                  <button
                    key={pNum}
                    type="button"
                    onClick={() => setPage(pNum)}
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '6px',
                      border: isCurrent ? 'none' : '1px solid #e2e8f0',
                      background: isCurrent ? '#ffcc00' : '#ffffff',
                      color: isCurrent ? '#0f172a' : '#64748b',
                      fontWeight: isCurrent ? 600 : 400,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '12px',
                      boxShadow: isCurrent ? '0 1px 4px rgba(255, 204, 0, 0.4)' : 'none',
                    }}
                  >
                    {pNum}
                  </button>
                );
              })}

              {/* Next */}
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '6px',
                  border: '1px solid #e2e8f0',
                  background: '#ffffff',
                  color: page >= totalPages ? '#cbd5e1' : '#64748b',
                  cursor: page >= totalPages ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '12px',
                }}
              >
                ›
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 6. Custom Confirmation Popup Modal (No browser alerts) */}
      {confirmModal && confirmModal.isOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '20px',
            backdropFilter: 'blur(3px)',
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              maxWidth: '440px',
              width: '100%',
              padding: '26px 24px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
            }}
          >
            {/* Red Trash Icon Circle */}
            <div
              style={{
                width: '52px',
                height: '52px',
                borderRadius: '50%',
                background: '#fee2e2',
                color: '#ef4444',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: '16px',
              }}
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6h18" />
                <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                <line x1="10" y1="11" x2="10" y2="17" />
                <line x1="14" y1="11" x2="14" y2="17" />
              </svg>
            </div>

            <h3 style={{ margin: '0 0 8px 0', fontSize: '1.15rem', fontWeight: 600, color: '#0f172a' }}>
              {confirmModal.isPermanent ? 'Permanently Delete Post?' : 'Move to Trash?'}
            </h3>
            <p style={{ margin: '0 0 22px 0', fontSize: '13.5px', color: '#64748b', lineHeight: 1.5 }}>
              {confirmModal.isPermanent ? (
                <>
                  Are you sure you want to permanently delete <strong>"{confirmModal.postTitle}"</strong>? This action cannot be undone.
                </>
              ) : (
                <>
                  Are you sure you want to move <strong>"{confirmModal.postTitle}"</strong> to trash? You can restore it anytime from the Trash tab.
                </>
              )}
            </p>

            <div style={{ display: 'flex', gap: '10px', width: '100%' }}>
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                style={{
                  flex: 1,
                  padding: '10px 16px',
                  borderRadius: '8px',
                  border: '1px solid #e2e8f0',
                  background: '#ffffff',
                  color: '#475569',
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeConfirmAction}
                style={{
                  flex: 1,
                  padding: '10px 16px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#ef4444',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(239, 68, 68, 0.3)',
                }}
              >
                {confirmModal.isPermanent ? 'Delete Permanently' : 'Move to Trash'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 7. Bulk Edit Articles Modal */}
      {showBulkEditModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '20px',
            backdropFilter: 'blur(3px)',
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '18px',
              maxWidth: '540px',
              width: '100%',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.28)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              maxHeight: '90vh',
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                padding: '20px 24px 16px',
                borderBottom: '1px solid #f1f5f9',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '10px',
                    background: '#fef3c7',
                    color: '#d97706',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="4" y1="21" x2="4" y2="14" />
                    <line x1="4" y1="10" x2="4" y2="3" />
                    <line x1="12" y1="21" x2="12" y2="12" />
                    <line x1="12" y1="8" x2="12" y2="3" />
                    <line x1="20" y1="21" x2="20" y2="16" />
                    <line x1="20" y1="12" x2="20" y2="3" />
                    <line x1="1" y1="14" x2="7" y2="14" />
                    <line x1="9" y1="8" x2="15" y2="8" />
                    <line x1="17" y1="16" x2="23" y2="16" />
                  </svg>
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#0f172a' }}>
                    Bulk Edit Articles
                  </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: '12.5px', color: '#64748b' }}>
                    Updating <strong>{selectedPosts.size}</strong> selected {selectedPosts.size === 1 ? 'article' : 'articles'}. Fields left untouched remain unchanged.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkEditModal(false)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex',
                  borderRadius: '6px',
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ padding: '18px 24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
              {/* Categories (Multi-Select) */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0284c7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 8 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
                    </svg>
                    <span>Categories (Multi-Select)</span>
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
                    <button
                      type="button"
                      onClick={() => setBulkCategoryIds(categories.map((c) => c.id))}
                      style={{ background: 'none', border: 'none', color: '#0284c7', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                    >
                      Select All
                    </button>
                    <span style={{ color: '#cbd5e1' }}>•</span>
                    <button
                      type="button"
                      onClick={() => setBulkCategoryIds([])}
                      style={{ background: 'none', border: 'none', color: '#64748b', fontWeight: 500, cursor: 'pointer', padding: 0 }}
                    >
                      Clear All
                    </button>
                  </div>
                </div>

                <div
                  style={{
                    border: '1px solid #cbd5e1',
                    borderRadius: '10px',
                    maxHeight: '148px',
                    overflowY: 'auto',
                    padding: '6px 10px',
                    background: '#ffffff',
                  }}
                >
                  {categories.length === 0 ? (
                    <div style={{ padding: '12px', textAlign: 'center', fontSize: '12.5px', color: '#94a3b8' }}>
                      No categories available.
                    </div>
                  ) : (
                    categories.map((cat) => {
                      const checked = bulkCategoryIds.includes(cat.id);
                      return (
                        <label
                          key={cat.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            padding: '6px 6px',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            fontSize: '13px',
                            color: '#1e293b',
                            background: checked ? '#fffdf0' : 'transparent',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setBulkCategoryIds((prev) => [...prev, cat.id]);
                              } else {
                                setBulkCategoryIds((prev) => prev.filter((id) => id !== cat.id));
                              }
                            }}
                            style={{ accentColor: '#ffcc00', cursor: 'pointer', width: '15px', height: '15px' }}
                          />
                          <span>{cat.name}</span>
                        </label>
                      );
                    })
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginTop: '6px', fontSize: '11.5px', color: '#64748b' }}>
                  <span>Leave all unchecked for &quot;No Change&quot;.</span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '12px', color: '#334155' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="bulkCatMode"
                        checked={bulkCategoryMode === 'add'}
                        onChange={() => setBulkCategoryMode('add')}
                        style={{ accentColor: '#eab308', cursor: 'pointer' }}
                      />
                      <span>Add to existing</span>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="bulkCatMode"
                        checked={bulkCategoryMode === 'replace'}
                        onChange={() => setBulkCategoryMode('replace')}
                        style={{ accentColor: '#eab308', cursor: 'pointer' }}
                      />
                      <span>Replace all categories</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Tags */}
              <div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: '#0f172a', marginBottom: '6px' }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z" />
                    <circle cx="7" cy="7" r="1.5" />
                  </svg>
                  <span>Tags</span>
                </label>
                <input
                  type="text"
                  value={bulkTagsInput}
                  onChange={(e) => setBulkTagsInput(e.target.value)}
                  placeholder="e.g. Architecture, Vastu, Interior Design"
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '10px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    color: '#0f172a',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginTop: '6px', fontSize: '11.5px', color: '#64748b' }}>
                  <span>Enter tags separated by commas.</span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '12px', color: '#334155' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="bulkTagMode"
                        checked={bulkTagMode === 'add'}
                        onChange={() => setBulkTagMode('add')}
                        style={{ accentColor: '#eab308', cursor: 'pointer' }}
                      />
                      <span>Add to existing</span>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="bulkTagMode"
                        checked={bulkTagMode === 'replace'}
                        onChange={() => setBulkTagMode('replace')}
                        style={{ accentColor: '#eab308', cursor: 'pointer' }}
                      />
                      <span>Replace all tags</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Author */}
              <div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: '#0f172a', marginBottom: '6px' }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                  <span>Author</span>
                </label>
                <select
                  value={bulkAuthorId}
                  onChange={(e) => setBulkAuthorId(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '10px',
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    fontSize: '13px',
                    color: '#0f172a',
                    outline: 'none',
                    cursor: 'pointer',
                    boxSizing: 'border-box',
                  }}
                >
                  <option value="">— No Change —</option>
                  {authors.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Status */}
              <div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: '#0f172a', marginBottom: '6px' }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="12 2 2 7 12 12 22 7 12 2" />
                    <polyline points="2 17 12 22 22 17" />
                    <polyline points="2 12 12 17 22 12" />
                  </svg>
                  <span>Status</span>
                </label>
                <select
                  value={bulkStatus}
                  onChange={(e) => setBulkStatus(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '10px',
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    fontSize: '13px',
                    color: '#0f172a',
                    outline: 'none',
                    cursor: 'pointer',
                    boxSizing: 'border-box',
                  }}
                >
                  <option value="">— No Change —</option>
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
            </div>

            {/* Modal Footer */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                padding: '16px 24px 20px',
                borderTop: '1px solid #f1f5f9',
                background: '#fafafa',
              }}
            >
              <button
                type="button"
                disabled={bulkLoading}
                onClick={async () => {
                  setShowBulkEditModal(false);
                  await handleBulkTrash();
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '9px 14px',
                  borderRadius: '10px',
                  border: '1px solid #fecaca',
                  background: '#ffffff',
                  color: '#ef4444',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: bulkLoading ? 'not-allowed' : 'pointer',
                }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 6h18" />
                  <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                  <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                </svg>
                <span>Move to Trash</span>
              </button>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                <button
                  type="button"
                  disabled={bulkLoading}
                  onClick={() => setShowBulkEditModal(false)}
                  style={{
                    padding: '9px 18px',
                    borderRadius: '10px',
                    border: '1px solid #e2e8f0',
                    background: '#ffffff',
                    color: '#475569',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={bulkLoading}
                  onClick={handleApplyBulkEdit}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '9px 18px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#ffcc00',
                    color: '#0f172a',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: bulkLoading ? 'not-allowed' : 'pointer',
                    boxShadow: '0 2px 8px rgba(255, 204, 0, 0.35)',
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  <span>{bulkLoading ? 'Applying...' : `Apply to ${selectedPosts.size} ${selectedPosts.size === 1 ? 'Post' : 'Posts'}`}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* 8. Draft / Post Preview Modal */}
      {previewPost && (
        <PostPreviewModal
          isOpen={!!previewPost}
          onClose={() => setPreviewPost(null)}
          title={previewPost.title}
          excerpt={previewPost.excerpt || undefined}
          status={previewPost.status}
          author={previewPost.author || null}
          readingTime={previewPost.reading_time}
          wordCount={previewPost.word_count}
          featuredMedia={
            previewPost.featured_image ||
            (defaultFeaturedImage
              ? ({
                  id: 'default-featured',
                  filename: 'default-featured.jpg',
                  original_name: 'default-featured.jpg',
                  url: defaultFeaturedImage,
                  mime_type: 'image/jpeg',
                  file_size: 0,
                  alt_text: previewPost.title,
                  storage_provider: 'external',
                  storage_path: defaultFeaturedImage,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                } as any)
              : null)
          }
          featuredImageCaption={previewPost.featured_image_caption || previewPost.featured_image?.caption || undefined}
          contentJson={previewPost.content}
          contentHtml={previewPost.content_html || undefined}
          categories={previewPost.categories || []}
          tags={previewPost.tags || []}
          publishedAt={previewPost.published_at}
          postId={previewPost.id}
          client={client}
        />
      )}
      {/* 9. Bulk Excel / JSON Import Modal */}
      {importMode && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '20px',
            backdropFilter: 'blur(3px)',
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '18px',
              maxWidth: '860px',
              width: '100%',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.28)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              maxHeight: '90vh',
            }}
          >
            {/* Header */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '16px',
                padding: '20px 24px 16px',
                borderBottom: '1px solid #f1f5f9',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    background: importMode === 'excel' ? '#ffcc00' : '#e0f2fe',
                    color: importMode === 'excel' ? '#0f172a' : '#0284c7',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {importMode === 'excel' ? (
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="17 8 12 3 7 8" />
                      <line x1="12" y1="3" x2="12" y2="15" />
                    </svg>
                  ) : (
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
                      <polyline points="14 2 14 8 20 8" />
                      <path d="m10 13-2 2 2 2" />
                      <path d="m14 17 2-2-2-2" />
                    </svg>
                  )}
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#0f172a' }}>
                    {importMode === 'excel' ? 'Bulk Excel Import Articles' : 'Bulk JSON Import Articles'}
                  </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: '12.5px', color: '#64748b' }}>
                    {importMode === 'excel'
                      ? 'Upload multiple blog posts from a single Excel spreadsheet (.xlsx, .xls) or CSV.'
                      : 'Upload multiple blog posts from a JSON file (.json) or paste structured JSON articles.'}
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() =>
                    importMode === 'excel' ? downloadSampleXlsxTemplate() : downloadSampleJsonTemplate()
                  }
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 14px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    color: '#0f172a',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>{importMode === 'excel' ? 'Download Excel Template (.xlsx)' : 'Download JSON Template (.json)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => !importingPosts && setImportMode(null)}
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    background: '#ffffff',
                    color: '#64748b',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Body */}
            <div style={{ padding: '20px 24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <input
                ref={importFileInputRef}
                type="file"
                accept={importMode === 'excel' ? '.xlsx,.xls,.csv' : '.json'}
                onChange={handleImportFileChange}
                style={{ display: 'none' }}
              />

              {/* JSON Mode Tabs */}
              {importMode === 'json' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setJsonInputTab('file')}
                    style={{
                      padding: '6px 14px',
                      borderRadius: '8px',
                      border: jsonInputTab === 'file' ? '1px solid #7dd3fc' : '1px solid #e2e8f0',
                      background: jsonInputTab === 'file' ? '#f0f9ff' : '#ffffff',
                      color: jsonInputTab === 'file' ? '#0284c7' : '#475569',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Upload .json File
                  </button>
                  <button
                    type="button"
                    onClick={() => setJsonInputTab('paste')}
                    style={{
                      padding: '6px 14px',
                      borderRadius: '8px',
                      border: jsonInputTab === 'paste' ? '1px solid #7dd3fc' : '1px solid #e2e8f0',
                      background: jsonInputTab === 'paste' ? '#f0f9ff' : '#ffffff',
                      color: jsonInputTab === 'paste' ? '#0284c7' : '#475569',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Paste JSON Text
                  </button>
                </div>
              )}

              {/* Click / Drag-and-Drop Zone */}
              {(importMode === 'excel' || jsonInputTab === 'file') && (
                <div
                  onClick={() => importFileInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingImportFile(true);
                  }}
                  onDragLeave={() => setIsDraggingImportFile(false)}
                  onDrop={async (e) => {
                    e.preventDefault();
                    setIsDraggingImportFile(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) await processImportFile(file);
                  }}
                  style={{
                    border: `2px dashed ${isDraggingImportFile ? (importMode === 'excel' ? '#eab308' : '#0284c7') : '#cbd5e1'}`,
                    borderRadius: '14px',
                    padding: '40px 24px',
                    textAlign: 'center',
                    background: isDraggingImportFile ? '#f8fafc' : '#ffffff',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <div
                    style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '12px',
                      background: importMode === 'excel' ? '#fef3c7' : '#e0f2fe',
                      color: importMode === 'excel' ? '#d97706' : '#0284c7',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {importMode === 'excel' ? (
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
                        <polyline points="14 2 14 8 20 8" />
                        <path d="M8 13h2" />
                        <path d="M8 17h2" />
                        <path d="M14 13h2" />
                        <path d="M14 17h2" />
                      </svg>
                    ) : (
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
                        <polyline points="14 2 14 8 20 8" />
                        <path d="m10 13-2 2 2 2" />
                        <path d="m14 17 2-2-2-2" />
                      </svg>
                    )}
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#0f172a' }}>
                    {importFileName
                      ? `Loaded: ${importFileName}`
                      : importMode === 'excel'
                        ? 'Click to browse or drag and drop your Excel file here'
                        : 'Click to browse or drag & drop your JSON file'}
                  </div>
                  <div style={{ fontSize: '12.5px', color: '#64748b' }}>
                    {importMode === 'excel' ? (
                      <>Supports Microsoft Excel (.xlsx, .xls) and CSV. Maximum recommended batch: 100 articles.</>
                    ) : (
                      <>
                        Supports standard <span style={{ color: '#0284c7', fontWeight: 500 }}>.json</span> article arrays matching the template schema
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Paste JSON Textarea */}
              {importMode === 'json' && jsonInputTab === 'paste' && (
                <div>
                  <textarea
                    rows={7}
                    value={importJsonText}
                    onChange={(e) => handleParsePastedJson(e.target.value)}
                    placeholder='[{"title": "My Post", "content_html": "<p>Hello world</p>", "categories": ["News"], "tags": ["Update"]}]'
                    style={{
                      width: '100%',
                      padding: '12px 14px',
                      borderRadius: '12px',
                      border: '1px solid #cbd5e1',
                      fontFamily: 'monospace',
                      fontSize: '12.5px',
                      color: '#0f172a',
                      boxSizing: 'border-box',
                      outline: 'none',
                    }}
                  />
                </div>
              )}

              {importError && (
                <div
                  style={{
                    padding: '10px 14px',
                    borderRadius: '8px',
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    color: '#dc2626',
                    fontSize: '12.5px',
                  }}
                >
                  {importError}
                </div>
              )}

              {/* Show Import Options & Preview Table once articles are parsed */}
              {parsedImportPreview.length > 0 && (
                <>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: '14px',
                      padding: '14px',
                      borderRadius: '10px',
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                    }}
                  >
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#334155', marginBottom: '5px' }}>
                        Default Status (if omitted in row)
                      </label>
                      <select
                        value={importDefaultStatus}
                        onChange={(e) => setImportDefaultStatus(e.target.value as PostStatus)}
                        style={{
                          width: '100%',
                          padding: '7px 10px',
                          borderRadius: '8px',
                          border: '1px solid #cbd5e1',
                          background: '#ffffff',
                          fontSize: '13px',
                        }}
                      >
                        <option value="draft">Draft</option>
                        <option value="published">Published</option>
                      </select>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 600, color: '#0f172a', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={importUseDefaultImage}
                          onChange={(e) => setImportUseDefaultImage(e.target.checked)}
                          style={{ accentColor: '#ffcc00', width: '15px', height: '15px' }}
                        />
                        <span>Use Default Featured Image when missing</span>
                      </label>
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px', paddingLeft: '23px' }}>
                        {defaultFeaturedImage
                          ? 'Configured in General Settings (auto-applied to rows without an image).'
                          : 'No Default Featured Image set yet in Settings → General.'}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#0f172a', marginBottom: '8px' }}>
                      Preview ({parsedImportPreview.length} {parsedImportPreview.length === 1 ? 'article' : 'articles'}):
                    </div>
                    <div style={{ maxHeight: '200px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                            <th style={{ padding: '8px 10px' }}>Title</th>
                            <th style={{ padding: '8px 10px' }}>Category</th>
                            <th style={{ padding: '8px 10px' }}>Tags</th>
                            <th style={{ padding: '8px 10px' }}>Status</th>
                            <th style={{ padding: '8px 10px' }}>Image</th>
                          </tr>
                        </thead>
                        <tbody>
                          {parsedImportPreview.slice(0, 50).map((row, idx) => (
                            <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '8px 10px', fontWeight: 500, color: '#0f172a' }}>{row.title}</td>
                              <td style={{ padding: '8px 10px', color: '#475569' }}>
                                {row.categoryNames.length > 0 ? row.categoryNames.join(', ') : '—'}
                              </td>
                              <td style={{ padding: '8px 10px', color: '#475569' }}>
                                {row.tagNames.length > 0 ? row.tagNames.join(', ') : '—'}
                              </td>
                              <td style={{ padding: '8px 10px', textTransform: 'capitalize' }}>{row.status}</td>
                              <td style={{ padding: '8px 10px', color: '#64748b' }}>
                                {row.featuredImageUrl
                                  ? 'Custom URL'
                                  : importUseDefaultImage && defaultFeaturedImage
                                    ? 'Default Image'
                                    : 'None'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Footer */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '16px 24px',
                borderTop: '1px solid #f1f5f9',
                background: '#ffffff',
              }}
            >
              <div style={{ fontSize: '12.5px', color: '#64748b' }}>
                {importProgress
                  ? `Importing ${importProgress.current} of ${importProgress.total}...`
                  : parsedImportPreview.length > 0
                    ? `${parsedImportPreview.length} ${parsedImportPreview.length === 1 ? 'article' : 'articles'} ready to import`
                    : importMode === 'excel'
                      ? 'Select or drop an Excel spreadsheet above to begin'
                      : 'Select or drop a JSON file with articles to begin.'}
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  disabled={importingPosts}
                  onClick={() => setImportMode(null)}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    background: '#ffffff',
                    color: '#334155',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={importingPosts || parsedImportPreview.length === 0}
                  onClick={handleExecuteBulkImport}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 16px',
                    borderRadius: '8px',
                    border: 'none',
                    background: parsedImportPreview.length === 0 ? '#e2e8f0' : '#ffcc00',
                    color: parsedImportPreview.length === 0 ? '#94a3b8' : '#0f172a',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: importingPosts || parsedImportPreview.length === 0 ? 'not-allowed' : 'pointer',
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                  <span>
                    {importingPosts
                      ? `Importing (${importProgress?.current || 0}/${importProgress?.total || 0})...`
                      : `Import ${parsedImportPreview.length} Articles`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
