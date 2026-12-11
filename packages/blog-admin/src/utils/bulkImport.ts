import { PostStatus } from '@zwantum/blog-types';

export interface NormalizedImportPost {
  title: string;
  slug?: string;
  excerpt?: string;
  content: Record<string, unknown>;
  content_html?: string;
  status: PostStatus;
  categoryNames: string[];
  tagNames: string[];
  authorName?: string;
  featuredImageUrl?: string;
  featuredImageCaption?: string;
  publishedAt?: string | null;
  isFeatured?: boolean;
  metaTitle?: string;
  metaDescription?: string;
  focusKeyword?: string;
}

export function slugifyText(str: string): string {
  return str
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * RFC-4180 compliant CSV parser supporting quoted fields, embedded commas,
 * escaped quotes (""), and multi-line cells.
 */
export function parseCsv(text: string): Record<string, string>[] {
  const cleanText = text.replace(/^\uFEFF/, ''); // Strip UTF-8 BOM if present
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentField);
        currentField = '';
      } else if (ch === '\r' && next === '\n') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
      } else {
        currentField += ch;
      }
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.trim());
  const records: Record<string, string>[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (row.every((cell) => !cell.trim())) continue;
    const obj: Record<string, string> = {};
    headers.forEach((header, idx) => {
      if (header) {
        obj[header] = (row[idx] ?? '').trim();
      }
    });
    records.push(obj);
  }

  return records;
}

/**
 * Zero-dependency .xlsx reader using browser DecompressionStream + DOMParser.
 */
async function extractZipEntries(buffer: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder();
  const entries = new Map<string, Uint8Array>();

  // Find End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid XLSX/ZIP file structure.');
  }

  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  let pos = cdOffset;

  while (pos < cdOffset + cdSize) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localHeaderOffset = view.getUint32(pos + 42, true);

    const fileName = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (fileName !== 'xl/sharedStrings.xml' && fileName !== 'xl/worksheets/sheet1.xml') {
      continue;
    }

    const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const compressed = bytes.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      entries.set(fileName, compressed);
    } else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('This browser does not support native XLSX decompression. Please upload a .csv file instead.');
      }
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(compressed as unknown as BufferSource);
      writer.close();
      const decompressed = await new Response(ds.readable).arrayBuffer();
      entries.set(fileName, new Uint8Array(decompressed));
    }
  }

  return entries;
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[0-9]/g, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

export async function parseXlsx(buffer: ArrayBuffer): Promise<Record<string, string>[]> {
  const entries = await extractZipEntries(buffer);
  const decoder = new TextDecoder();
  const parser = new DOMParser();

  // 1. Parse sharedStrings.xml if present
  const sharedStrings: string[] = [];
  const ssBytes = entries.get('xl/sharedStrings.xml');
  if (ssBytes) {
    const ssDoc = parser.parseFromString(decoder.decode(ssBytes), 'application/xml');
    const siNodes = Array.from(ssDoc.getElementsByTagName('si'));
    for (const si of siNodes) {
      const tNodes = Array.from(si.getElementsByTagName('t'));
      sharedStrings.push(tNodes.map((t) => t.textContent || '').join(''));
    }
  }

  // 2. Parse sheet1.xml
  const sheetBytes = entries.get('xl/worksheets/sheet1.xml');
  if (!sheetBytes) {
    throw new Error('Could not find sheet1.xml inside the Excel workbook.');
  }

  const sheetDoc = parser.parseFromString(decoder.decode(sheetBytes), 'application/xml');
  const rowNodes = Array.from(sheetDoc.getElementsByTagName('row'));
  if (rowNodes.length < 2) return [];

  const matrix: string[][] = [];
  for (const rowNode of rowNodes) {
    const rowArr: string[] = [];
    const cellNodes = Array.from(rowNode.getElementsByTagName('c'));
    for (const cell of cellNodes) {
      const ref = cell.getAttribute('r') || '';
      const colIdx = ref ? colRefToIndex(ref) : rowArr.length;
      const cellType = cell.getAttribute('t');
      let value = '';

      if (cellType === 'inlineStr') {
        const tNodes = Array.from(cell.getElementsByTagName('t'));
        value = tNodes.map((t) => t.textContent || '').join('');
      } else {
        const vNode = cell.getElementsByTagName('v')[0];
        const rawVal = vNode?.textContent || '';
        if (cellType === 's') {
          value = sharedStrings[Number(rawVal)] ?? '';
        } else {
          value = rawVal;
        }
      }

      rowArr[colIdx] = value.trim();
    }
    matrix.push(rowArr);
  }

  const headers = (matrix[0] || []).map((h) => (h || '').trim());
  const records: Record<string, string>[] = [];

  for (let r = 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || row.every((c) => !c || !c.trim())) continue;
    const obj: Record<string, string> = {};
    headers.forEach((header, idx) => {
      if (header) {
        obj[header] = (row[idx] ?? '').trim();
      }
    });
    records.push(obj);
  }

  return records;
}

export function parseJsonPosts(text: string): Record<string, any>[] {
  const parsed = JSON.parse(text);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.posts)) return parsed.posts;
  if (parsed && Array.isArray(parsed.data)) return parsed.data;
  if (parsed && typeof parsed === 'object' && parsed.title) return [parsed];
  throw new Error('JSON must be an array of post objects or { "posts": [...] }.');
}

function buildContentFromInput(rawContent: any, rawHtml?: string): { json: Record<string, unknown>; html?: string } {
  if (rawContent && typeof rawContent === 'object' && rawContent.type === 'doc') {
    return { json: rawContent, html: rawHtml };
  }

  const textOrHtml = typeof rawContent === 'string' ? rawContent.trim() : (rawHtml || '').trim();
  if (!textOrHtml) {
    return { json: { type: 'doc', content: [{ type: 'paragraph' }] }, html: '' };
  }

  // Try parsing JSON stringified Tiptap doc
  if (textOrHtml.startsWith('{')) {
    try {
      const parsed = JSON.parse(textOrHtml);
      if (parsed && parsed.type === 'doc') {
        return { json: parsed, html: rawHtml };
      }
    } catch {
      // fall through
    }
  }

  const looksLikeHtml = /<[a-z][\s\S]*>/i.test(textOrHtml);
  if (looksLikeHtml) {
    // Strip tags for simple fallback paragraph nodes while preserving full HTML in content_html
    const plainBlocks = textOrHtml
      .replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi, '\n\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter(Boolean);

    return {
      json: {
        type: 'doc',
        content:
          plainBlocks.length > 0
            ? plainBlocks.map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] }))
            : [{ type: 'paragraph' }],
      },
      html: textOrHtml,
    };
  }

  const paragraphs = textOrHtml
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);

  const html = paragraphs.map((p) => `<p>${p.replace(/\n/g, '<br />')}</p>`).join('');
  return {
    json: {
      type: 'doc',
      content:
        paragraphs.length > 0
          ? paragraphs.map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] }))
          : [{ type: 'paragraph' }],
    },
    html,
  };
}

function getField(raw: Record<string, any>, keys: string[]): any {
  const lowerMap = new Map<string, any>();
  for (const [k, v] of Object.entries(raw)) {
    lowerMap.set(k.trim().toLowerCase().replace(/[\s-]+/g, '_'), v);
  }
  for (const key of keys) {
    const val = lowerMap.get(key);
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return val;
    }
  }
  return undefined;
}

function splitListField(val: any): string[] {
  if (Array.isArray(val)) {
    return val.map((v) => (typeof v === 'string' ? v.trim() : v?.name || '')).filter(Boolean);
  }
  if (typeof val === 'string') {
    return val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export function normalizeImportedPost(
  raw: Record<string, any>,
  defaultStatus: PostStatus = 'draft'
): NormalizedImportPost | null {
  const titleVal = getField(raw, ['title', 'post_title', 'headline']);
  if (!titleVal || !String(titleVal).trim()) return null;

  const title = String(titleVal).trim();
  const rawSlug = getField(raw, ['slug', 'url_slug', 'permalink']);
  const slug = rawSlug ? slugifyText(String(rawSlug)) : slugifyText(title);

  const excerptVal = getField(raw, ['excerpt', 'summary', 'description', 'short_description']);
  const contentVal = getField(raw, ['content', 'body', 'article_content']);
  const contentHtmlVal = getField(raw, ['content_html', 'html', 'body_html']);
  const { json: content, html: content_html } = buildContentFromInput(contentVal, contentHtmlVal ? String(contentHtmlVal) : undefined);

  const rawStatus = String(getField(raw, ['status', 'post_status']) || defaultStatus).toLowerCase().trim();
  const validStatuses: PostStatus[] = ['draft', 'published', 'scheduled', 'archived'];
  const status: PostStatus = validStatuses.includes(rawStatus as PostStatus)
    ? (rawStatus as PostStatus)
    : defaultStatus;

  const categoryNames = splitListField(getField(raw, ['categories', 'category', 'category_name']));
  const tagNames = splitListField(getField(raw, ['tags', 'tag']));
  const authorVal = getField(raw, ['author', 'author_name']);
  const featuredImageVal = getField(raw, ['featured_image', 'featured_image_url', 'image', 'cover_image', 'image_url']);
  const featuredImageCaptionVal = getField(raw, ['featured_image_caption', 'image_caption', 'caption']);
  const publishedAtVal = getField(raw, ['published_at', 'publish_date', 'date']);
  const isFeaturedVal = getField(raw, ['is_featured', 'featured']);

  const metaTitle = getField(raw, ['meta_title', 'seo_title']);
  const metaDescription = getField(raw, ['meta_description', 'seo_description']);
  const focusKeyword = getField(raw, ['focus_keyword', 'keyword']);

  let parsedPublishedAt: string | null | undefined = undefined;
  if (publishedAtVal) {
    const d = new Date(String(publishedAtVal));
    if (!Number.isNaN(d.getTime())) {
      parsedPublishedAt = d.toISOString();
    }
  }

  return {
    title,
    slug,
    excerpt: excerptVal ? String(excerptVal).trim() : undefined,
    content,
    content_html,
    status,
    categoryNames,
    tagNames,
    authorName: authorVal ? (typeof authorVal === 'object' ? authorVal.name : String(authorVal).trim()) : undefined,
    featuredImageUrl: featuredImageVal
      ? typeof featuredImageVal === 'object'
        ? featuredImageVal.url
        : String(featuredImageVal).trim()
      : undefined,
    featuredImageCaption: featuredImageCaptionVal ? String(featuredImageCaptionVal).trim() : undefined,
    publishedAt: parsedPublishedAt,
    isFeatured: isFeaturedVal === true || String(isFeaturedVal).toLowerCase() === 'true' || String(isFeaturedVal) === '1',
    metaTitle: metaTitle ? String(metaTitle).trim() : undefined,
    metaDescription: metaDescription ? String(metaDescription).trim() : undefined,
    focusKeyword: focusKeyword ? String(focusKeyword).trim() : undefined,
  };
}

export function downloadSampleCsvTemplate() {
  const csv = [
    'title,slug,excerpt,content,categories,tags,author,status,featured_image,meta_title,meta_description',
    '"Sample Vastu Article","sample-vastu-article","A quick summary of the article.","<p>Full article HTML or plain text body goes here.</p>","Architectural Vastu","Energy Flow, Interior Design","Dr. Aarav Sharma","draft","","Sample Vastu Article | Blog","A quick summary for search engines."',
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'zwantum-blog-import-template.csv';
  a.click();
  URL.revokeObjectURL(url);
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoredZip(files: Array<{ name: string; data: Uint8Array }>): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const crc = crc32(file.data);
    const size = file.data.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true); // stored (no compression)
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, file.data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + size;
  }

  const cdSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  return new Blob([...(localParts as BlobPart[]), ...(centralParts as BlobPart[]), eocd as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function indexToColLetter(idx: number): string {
  let s = '';
  let n = idx + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function downloadSampleXlsxTemplate() {
  const headers = ['title', 'slug', 'excerpt', 'content', 'categories', 'tags', 'author', 'status', 'featured_image', 'meta_title', 'meta_description'];
  const sampleRow = [
    'Sample Vastu Article',
    'sample-vastu-article',
    'A quick summary of the article.',
    '<p>Full article HTML or plain text body goes here.</p>',
    'Architectural Vastu',
    'Energy Flow, Interior Design',
    'Dr. Aarav Sharma',
    'draft',
    '',
    'Sample Vastu Article | Blog',
    'A quick summary for search engines.',
  ];

  const rowsXml = [headers, sampleRow]
    .map((row, rIdx) => {
      const cells = row
        .map((val, cIdx) => {
          const ref = `${indexToColLetter(cIdx)}${rIdx + 1}`;
          return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(val)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rIdx + 1}">${cells}</row>`;
    })
    .join('');

  const enc = new TextEncoder();
  const blob = buildStoredZip([
    {
      name: '[Content_Types].xml',
      data: enc.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '</Types>'
      ),
    },
    {
      name: '_rels/.rels',
      data: enc.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          '</Relationships>'
      ),
    },
    {
      name: 'xl/workbook.xml',
      data: enc.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          '<sheets><sheet name="Articles" sheetId="1" r:id="rId1"/></sheets>' +
          '</workbook>'
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: enc.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
          '</Relationships>'
      ),
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>`
      ),
    },
  ]);

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'zwantum-blog-import-template.xlsx';
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadSampleJsonTemplate() {
  const sample = [
    {
      title: 'Sample Vastu Article',
      slug: 'sample-vastu-article',
      excerpt: 'A quick summary of the article.',
      content_html: '<p>Full article HTML or plain text body goes here.</p>',
      categories: ['Architectural Vastu'],
      tags: ['Energy Flow', 'Interior Design'],
      author: 'Dr. Aarav Sharma',
      status: 'draft',
      featured_image: '',
      meta_title: 'Sample Vastu Article | Blog',
      meta_description: 'A quick summary for search engines.',
    },
  ];

  const blob = new Blob([JSON.stringify(sample, null, 2)], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'zwantum-blog-import-template.json';
  a.click();
  URL.revokeObjectURL(url);
}
