import React, { useEffect, useMemo, useState, forwardRef, useImperativeHandle, useRef } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import { BlogEditorConfig, BlogEditorHandle } from '@zwantum/blog-types';
import { getBlogEditorExtensions } from '../extensions';
import { EditorToolbar } from './EditorToolbar';
import { EditorBubbleMenu } from './BubbleMenu';
import { useAutosave } from '../hooks/useAutosave';
import '../styles/editor.css';

export type { BlogEditorHandle } from '@zwantum/blog-types';

export interface BlogEditorProps {
  content?: Record<string, unknown> | string;
  onChange?: (contentJson: Record<string, unknown>, contentHtml: string) => void;
  config?: BlogEditorConfig;
  placeholder?: string;
  readOnly?: boolean;
  onOpenMediaLibrary?: () => void;
  onAutosave?: (contentJson: Record<string, unknown>) => Promise<void> | void;
  enableAutosave?: boolean;
  className?: string;
}

export function formatHtml(html: string): string {
  if (!html) return '';
  try {
    const inlineTags = new Set([
      'a', 'abbr', 'b', 'br', 'cite', 'code', 'del', 'em', 'i', 'ins',
      'kbd', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub',
      'sup', 'time', 'u', 'var', 'wbr',
    ]);
    const selfClosing = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;
    const spacingAfterBlock = /^(p|h[1-6]|ul|ol|blockquote|pre|table|div|section|article|figure|hr)$/i;

    const tokens = html.replace(/>\s+</g, '><').match(/<!--[\s\S]*?-->|<[^>]+>|[^<]+/g) || [];
    const lines: string[] = [];
    let indent = 0;
    let currentLine = '';
    const tab = '  ';

    const flushLine = () => {
      if (currentLine.trim()) {
        lines.push(currentLine);
      }
      currentLine = '';
    };

    for (const token of tokens) {
      if (token.startsWith('<!--')) {
        flushLine();
        lines.push(`${tab.repeat(indent)}${token}`);
        continue;
      }

      if (token.startsWith('</')) {
        const tagName = (token.match(/<\/([a-zA-Z0-9-]+)/)?.[1] || '').toLowerCase();
        if (inlineTags.has(tagName)) {
          currentLine += token;
        } else {
          indent = Math.max(0, indent - 1);
          if (currentLine.trim() && currentLine.trimStart().startsWith(`<${tagName}`)) {
            // Single-line block like <p>Hello <strong>world</strong></p>
            currentLine += token;
            flushLine();
          } else {
            flushLine();
            lines.push(`${tab.repeat(indent)}${token}`);
          }
          if (indent === 0 && spacingAfterBlock.test(tagName)) {
            lines.push('');
          }
        }
        continue;
      }

      if (token.startsWith('<')) {
        const tagName = (token.match(/<([a-zA-Z0-9-]+)/)?.[1] || '').toLowerCase();
        const isSelf = token.endsWith('/>') || selfClosing.test(tagName);

        if (inlineTags.has(tagName)) {
          if (!currentLine) currentLine = tab.repeat(indent);
          currentLine += token;
        } else if (isSelf) {
          flushLine();
          lines.push(`${tab.repeat(indent)}${token}`);
          if (indent === 0 && spacingAfterBlock.test(tagName)) {
            lines.push('');
          }
        } else {
          flushLine();
          currentLine = `${tab.repeat(indent)}${token}`;
          indent++;
        }
        continue;
      }

      // Text node
      if (!currentLine) currentLine = tab.repeat(indent);
      currentLine += token;
    }

    flushLine();
    const res = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    return res || html;
  } catch (err) {
    console.warn('formatHtml error:', err);
    return html;
  }
}

function renderTextWithSearch(text: string, query: string, keyPrefix: string): React.ReactNode {
  if (!query) return text;
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let idx = lowerText.indexOf(lowerQuery);
  let matchIdx = 0;

  while (idx !== -1) {
    if (idx > lastIndex) {
      parts.push(text.slice(lastIndex, idx));
    }
    parts.push(
      <mark
        key={`${keyPrefix}-m-${matchIdx++}`}
        style={{ background: '#fde047', color: '#0f172a', borderRadius: '2px', padding: 0 }}
      >
        {text.slice(idx, idx + query.length)}
      </mark>
    );
    lastIndex = idx + query.length;
    idx = lowerText.indexOf(lowerQuery, lastIndex);
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function renderTagHighlighted(tag: string, query: string, keyPrefix: string): React.ReactNode {
  const match = tag.match(/^(<\/?)([a-zA-Z0-9-]+)([\s\S]*?)(\/?>)$/);
  if (!match) return <span style={{ color: '#94a3b8' }}>{renderTextWithSearch(tag, query, keyPrefix)}</span>;

  const [, openBracket, tagName, attrsRaw, closeBracket] = match;
  const attrParts: React.ReactNode[] = [];
  const attrRegex = /(\s+)([a-zA-Z0-9:-]+)(=)("[^"]*"|'[^']*')|(\s+)([a-zA-Z0-9:-]+)/g;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  let aIdx = 0;

  while ((m = attrRegex.exec(attrsRaw)) !== null) {
    if (m.index > lastIdx) {
      attrParts.push(renderTextWithSearch(attrsRaw.slice(lastIdx, m.index), query, `${keyPrefix}-pre-${aIdx}`));
    }
    if (m[2]) {
      attrParts.push(m[1]);
      attrParts.push(
        <span key={`${keyPrefix}-ak-${aIdx}`} style={{ color: '#c084fc' }}>
          {renderTextWithSearch(m[2], query, `${keyPrefix}-ak-${aIdx}`)}
        </span>
      );
      attrParts.push(
        <span key={`${keyPrefix}-aeq-${aIdx}`} style={{ color: '#64748b' }}>
          {m[3]}
        </span>
      );
      attrParts.push(
        <span key={`${keyPrefix}-av-${aIdx}`} style={{ color: '#a3e635' }}>
          {renderTextWithSearch(m[4], query, `${keyPrefix}-av-${aIdx}`)}
        </span>
      );
    } else if (m[6]) {
      attrParts.push(m[5]);
      attrParts.push(
        <span key={`${keyPrefix}-ab-${aIdx}`} style={{ color: '#c084fc' }}>
          {renderTextWithSearch(m[6], query, `${keyPrefix}-ab-${aIdx}`)}
        </span>
      );
    }
    lastIdx = attrRegex.lastIndex;
    aIdx++;
  }

  if (lastIdx < attrsRaw.length) {
    attrParts.push(renderTextWithSearch(attrsRaw.slice(lastIdx), query, `${keyPrefix}-tail`));
  }

  return (
    <>
      <span style={{ color: '#64748b' }}>{openBracket}</span>
      <span style={{ color: '#38bdf8', fontWeight: 600 }}>{renderTextWithSearch(tagName, query, `${keyPrefix}-tn`)}</span>
      {attrParts}
      <span style={{ color: '#64748b' }}>{closeBracket}</span>
    </>
  );
}

function highlightHtml(code: string, searchQuery: string): React.ReactNode[] {
  const tokens = code.match(/<!--[\s\S]*?-->|<[^>]+>|[^<]+/g) || [code];
  return tokens.map((token, i) => {
    if (token.startsWith('<!--')) {
      return (
        <span key={i} style={{ color: '#64748b', fontStyle: 'italic' }}>
          {renderTextWithSearch(token, searchQuery, `c-${i}`)}
        </span>
      );
    }
    if (token.startsWith('<') && token.endsWith('>')) {
      return <React.Fragment key={i}>{renderTagHighlighted(token, searchQuery, `t-${i}`)}</React.Fragment>;
    }
    return (
      <span key={i} style={{ color: '#e2e8f0' }}>
        {renderTextWithSearch(token, searchQuery, `tx-${i}`)}
      </span>
    );
  });
}

export const BlogEditor = forwardRef<BlogEditorHandle, BlogEditorProps>(({
  content,
  onChange,
  config,
  readOnly = false,
  onOpenMediaLibrary,
  onAutosave,
  enableAutosave = true,
  className = '',
}, ref) => {
  const [wordCount, setWordCount] = useState(0);
  const [charCount, setCharCount] = useState(0);

  // Dual-mode source code editor states
  const [isCodeView, setIsCodeView] = useState(false);
  const [codeContent, setCodeContent] = useState('');
  const [isWordWrap, setIsWordWrap] = useState(true);
  const [isCopied, setIsCopied] = useState(false);
  const [codeSearch, setCodeSearch] = useState('');
  const [codeSearchIndex, setCodeSearchIndex] = useState(0);
  const codeGutterRef = useRef<HTMLDivElement>(null);
  const codeHighlightRef = useRef<HTMLPreElement>(null);
  const codeTextareaRef = useRef<HTMLTextAreaElement>(null);

  const extensions = useMemo(() => getBlogEditorExtensions(config), [config]);

  const initialContent = useMemo(() => {
    if (!content) return { type: 'doc', content: [{ type: 'paragraph' }] };
    return content;
  }, [content]);

  const editor = useEditor({
    extensions,
    content: initialContent,
    editable: !readOnly,
    editorProps: {
      attributes: {
        class: 'tiptap ProseMirror focus:outline-none',
        style: 'min-height: 280px; outline: none;',
      },
    },
    onUpdate: ({ editor }) => {
      const json = editor.getJSON() as Record<string, unknown>;
      const html = editor.getHTML();

      // Calculate counts
      const text = editor.getText();
      const words = text.trim() ? text.trim().split(/\s+/).length : 0;
      setWordCount(words);
      setCharCount(text.length);

      setCurrentJson(json);

      if (onChange) {
        onChange(json, html);
      }
    },
  });

  // Synchronize Code View on Scroll
  const handleCodeScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    if (codeGutterRef.current) {
      codeGutterRef.current.scrollTop = e.currentTarget.scrollTop;
    }
    if (codeHighlightRef.current) {
      codeHighlightRef.current.scrollTop = e.currentTarget.scrollTop;
      codeHighlightRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
  };

  const codeMatchPositions = useMemo(() => {
    const q = codeSearch.trim().toLowerCase();
    if (!q || !codeContent) return [];
    const lower = codeContent.toLowerCase();
    const positions: number[] = [];
    let pos = lower.indexOf(q);
    while (pos !== -1) {
      positions.push(pos);
      pos = lower.indexOf(q, pos + q.length);
    }
    return positions;
  }, [codeContent, codeSearch]);

  const handleFindNextInCode = () => {
    if (codeMatchPositions.length === 0 || !codeTextareaRef.current) return;
    const nextIdx = codeSearchIndex % codeMatchPositions.length;
    const start = codeMatchPositions[nextIdx];
    const end = start + codeSearch.trim().length;
    const ta = codeTextareaRef.current;
    ta.focus();
    ta.setSelectionRange(start, end);
    // Scroll textarea roughly to the matched line
    const linesBefore = codeContent.slice(0, start).split('\n').length - 1;
    const approxTop = Math.max(0, linesBefore * 21.45 - 120);
    ta.scrollTop = approxTop;
    if (codeGutterRef.current) codeGutterRef.current.scrollTop = approxTop;
    if (codeHighlightRef.current) codeHighlightRef.current.scrollTop = approxTop;
    setCodeSearchIndex((nextIdx + 1) % codeMatchPositions.length);
  };

  // Toggle between WYSIWYG Visual view and Raw HTML Source Code view
  const handleToggleCodeView = () => {
    if (!editor) return;

    if (!isCodeView) {
      // Switching to HTML View: serialize document to clean indented HTML
      try {
        const html = editor.getHTML() || '';
        let formatted = '';
        try {
          formatted = formatHtml(html);
        } catch {
          formatted = html;
        }
        setCodeContent(formatted || html || '<p></p>');
      } catch (err) {
        console.error('Failed to get HTML from editor:', err);
        setCodeContent('<p></p>');
      }
      setIsCodeView(true);
    } else {
      // Switching back to Visual View: parse edited HTML back into TipTap
      try {
        editor.commands.setContent(codeContent || '<p></p>', false);
        const json = editor.getJSON() as Record<string, unknown>;
        const html = editor.getHTML();
        setCurrentJson(json);
        if (onChange) {
          onChange(json, html);
        }
      } catch (err) {
        console.error('Failed to parse HTML back to editor:', err);
      }
      setIsCodeView(false);
    }
  };

  // Expose imperative handle for synchronous flush & snapshot extraction & image insertion
  useImperativeHandle(ref, () => ({
    flush: () => {
      if (!editor) {
        return {
          html: '',
          json: { type: 'doc', content: [{ type: 'paragraph' }] },
          isEmpty: true,
        };
      }
      // If currently in code view, commit the edited HTML to TipTap first
      if (isCodeView) {
        editor.commands.setContent(codeContent, false);
      }
      const json = editor.getJSON() as Record<string, unknown>;
      const html = editor.getHTML();
      const text = editor.getText();
      const isEmpty = !text.trim() || html === '<p></p>' || html === '';
      return { html, json, isEmpty };
    },
    getHTML: () => {
      if (isCodeView) return codeContent;
      return editor ? editor.getHTML() : '';
    },
    getJSON: () => (editor ? (editor.getJSON() as Record<string, unknown>) : { type: 'doc', content: [{ type: 'paragraph' }] }),
    focus: () => {
      if (isCodeView) {
        codeTextareaRef.current?.focus();
      } else {
        editor?.commands.focus();
      }
    },
    isEmpty: () => {
      if (!editor) return true;
      if (isCodeView) return !codeContent.trim();
      const text = editor.getText();
      const html = editor.getHTML();
      return !text.trim() || html === '<p></p>' || html === '';
    },
    insertImage: (src: string, alt?: string, caption?: string) => {
      if (!editor) return;
      editor.chain().focus().insertContent({
        type: 'image',
        attrs: {
          src,
          alt: alt || '',
          caption: caption || undefined,
        },
      }).run();
    },
  }), [editor, isCodeView, codeContent]);

  // Calculate reading time
  const readingTime = Math.max(1, Math.ceil(wordCount / 200));

  // Autosave setup
  const [currentJson, setCurrentJson] = useState<Record<string, unknown>>({});

  useEffect(() => {
    if (editor) {
      setCurrentJson(editor.getJSON() as Record<string, unknown>);
    }
  }, [editor]);

  const { isSaving, lastSaved } = useAutosave({
    data: currentJson,
    onSave: async (json) => {
      if (onAutosave) {
        await onAutosave(json);
      }
    },
    enabled: enableAutosave && !!onAutosave && !readOnly,
    debounceMs: 3000,
  });

  // Keep content in sync only if incoming content differs from current editor state
  useEffect(() => {
    if (editor && content && !editor.isFocused && !isCodeView) {
      const currentStr = JSON.stringify(editor.getJSON());
      const incomingStr = JSON.stringify(content);
      if (currentStr !== incomingStr) {
        editor.commands.setContent(content, false);
      }
    }
  }, [content, editor, isCodeView]);

  const codeLines = useMemo(() => {
    if (!codeContent || typeof codeContent !== 'string') return ['1'];
    const lines = codeContent.split('\n');
    return lines.length > 0 ? lines : ['1'];
  }, [codeContent]);

  return (
    <div className={`zw-blog-editor-container ${className}`}>
      {!readOnly && (
        <>
          <EditorToolbar
            editor={editor}
            onOpenMediaLibrary={onOpenMediaLibrary}
            isCodeView={isCodeView}
            onToggleCodeView={handleToggleCodeView}
          />
          {/* Keep EditorBubbleMenu mounted inside DOM to prevent TipTap plugin unmount crash */}
          <div style={{ display: isCodeView ? 'none' : 'block' }}>
            <EditorBubbleMenu editor={editor} />
          </div>
        </>
      )}

      {/* CRUCIAL (Crash Prevention): TipTap EditorContent is NEVER unmounted. It is kept mounted in DOM with display: none */}
      <div
        className="zw-blog-editor-content"
        style={{ display: isCodeView ? 'none' : 'block', cursor: 'text' }}
        onClick={() => {
          if (editor && !editor.isFocused) {
            editor.commands.focus('end');
          }
        }}
      >
        <EditorContent editor={editor} />
      </div>

      {/* Dual-Mode HTML Source Code View Panel */}
      {isCodeView && (
        <div
          className="zw-blog-code-view-container"
          style={{
            display: 'flex',
            flexDirection: 'column',
            background: '#0f172a',
            color: '#f8fafc',
            borderTop: '1px solid #1e293b',
            minHeight: '420px',
            width: '100%',
            boxSizing: 'border-box',
          }}
        >
          <div
            className="zw-blog-code-view-header"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 16px',
              background: '#1e293b',
              borderBottom: '1px solid #334155',
            }}
          >
            <div
              className="zw-blog-code-view-title"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '13px',
                fontWeight: 600,
                color: '#e2e8f0',
              }}
            >
              <span style={{ fontSize: '14px', color: '#38bdf8', fontFamily: 'monospace' }}>&lt;/&gt;</span>
              <span>HTML Source Code</span>
            </div>

            <div className="zw-blog-code-view-actions" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {/* Find in HTML */}
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: '#0f172a',
                  border: '1px solid #334155',
                  borderRadius: '6px',
                  padding: '3px 8px',
                }}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="text"
                  value={codeSearch}
                  onChange={(e) => {
                    setCodeSearch(e.target.value);
                    setCodeSearchIndex(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleFindNextInCode();
                    }
                  }}
                  placeholder="Find in HTML..."
                  style={{
                    background: 'transparent',
                    border: 'none',
                    outline: 'none',
                    color: '#f1f5f9',
                    fontSize: '12px',
                    width: '120px',
                  }}
                />
                {codeSearch.trim() && (
                  <span style={{ fontSize: '11px', color: codeMatchPositions.length > 0 ? '#38bdf8' : '#f87171', fontWeight: 600 }}>
                    {codeMatchPositions.length}
                  </span>
                )}
                {codeMatchPositions.length > 0 && (
                  <button
                    type="button"
                    onClick={handleFindNextInCode}
                    title="Jump to next match (Enter)"
                    style={{
                      background: '#334155',
                      border: 'none',
                      color: '#e2e8f0',
                      fontSize: '11px',
                      padding: '2px 6px',
                      borderRadius: '4px',
                      cursor: 'pointer',
                    }}
                  >
                    Next
                  </button>
                )}
              </div>

              <button
                type="button"
                className={`zw-blog-code-action-btn ${isWordWrap ? 'is-active' : ''}`}
                onClick={() => setIsWordWrap((prev) => !prev)}
                title="Toggle Word Wrap"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '4px 10px',
                  fontSize: '12px',
                  fontWeight: 600,
                  color: isWordWrap ? '#ffffff' : '#cbd5e1',
                  background: isWordWrap ? '#0284c7' : '#334155',
                  border: isWordWrap ? '1px solid #38bdf8' : '1px solid #475569',
                  borderRadius: '6px',
                  cursor: 'pointer',
                }}
              >
                Wrap: {isWordWrap ? 'ON' : 'OFF'}
              </button>

              <button
                type="button"
                className="zw-blog-code-action-btn"
                onClick={() => {
                  if (navigator.clipboard) {
                    navigator.clipboard.writeText(codeContent);
                    setIsCopied(true);
                    setTimeout(() => setIsCopied(false), 2000);
                  }
                }}
                title="Copy HTML to clipboard"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '4px 10px',
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#cbd5e1',
                  background: '#334155',
                  border: '1px solid #475569',
                  borderRadius: '6px',
                  cursor: 'pointer',
                }}
              >
                {isCopied ? (
                  <>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span style={{ color: '#86efac' }}>Copied!</span>
                  </>
                ) : (
                  <>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                    Copy HTML
                  </>
                )}
              </button>
            </div>
          </div>

          <div
            className="zw-blog-code-view-editor"
            style={{
              display: 'flex',
              position: 'relative',
              height: '420px',
              minHeight: '380px',
              overflow: 'hidden',
              background: '#0f172a',
            }}
          >
            {/* Line Numbers Gutter */}
            <div
              ref={codeGutterRef}
              className="zw-blog-code-gutter"
              aria-hidden="true"
              style={{
                width: '52px',
                padding: '16px 8px 16px 4px',
                background: '#090d16',
                borderRight: '1px solid #1e293b',
                color: '#64748b',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                fontSize: '13px',
                lineHeight: '1.65',
                textAlign: 'right',
                userSelect: 'none',
                overflowY: 'hidden',
                boxSizing: 'border-box',
                flexShrink: 0,
              }}
            >
              {codeLines.map((_, i) => (
                <div key={i} className="zw-blog-code-gutter-line" style={{ height: '21.45px' }}>
                  {i + 1}
                </div>
              ))}
            </div>

            {/* Syntax-Highlighted Overlay + Transparent Editable Textarea */}
            <div style={{ position: 'relative', flex: 1, overflow: 'hidden', background: '#0f172a' }}>
              <pre
                ref={codeHighlightRef}
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  margin: 0,
                  padding: '16px',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                  fontSize: '13px',
                  lineHeight: '1.65',
                  tabSize: 2,
                  boxSizing: 'border-box',
                  whiteSpace: isWordWrap ? 'pre-wrap' : 'pre',
                  wordBreak: isWordWrap ? 'break-word' : 'normal',
                  overflowWrap: isWordWrap ? 'break-word' : 'normal',
                  overflow: 'hidden',
                  pointerEvents: 'none',
                  color: '#e2e8f0',
                }}
              >
                {highlightHtml(codeContent, codeSearch.trim())}
                {'\n'}
              </pre>

              <textarea
                ref={codeTextareaRef}
                className={`zw-blog-code-textarea ${isWordWrap ? 'wrap' : 'nowrap'}`}
                value={codeContent}
                onChange={(e) => {
                  const val = e.target.value;
                  setCodeContent(val);
                  // Real-time word and char count updates in code mode
                  setCharCount(val.length);
                  const words = val.replace(/<[^>]*>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
                  setWordCount(words);
                }}
                onScroll={handleCodeScroll}
                spellCheck={false}
                placeholder="<!-- Write or paste valid HTML source code here -->"
                style={{
                  position: 'relative',
                  width: '100%',
                  height: '100%',
                  padding: '16px',
                  background: 'transparent',
                  color: 'transparent',
                  caretColor: '#f8fafc',
                  border: 'none',
                  outline: 'none',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                  fontSize: '13px',
                  lineHeight: '1.65',
                  resize: 'none',
                  overflowY: 'auto',
                  tabSize: 2,
                  boxSizing: 'border-box',
                  whiteSpace: isWordWrap ? 'pre-wrap' : 'pre',
                  wordBreak: isWordWrap ? 'break-word' : 'normal',
                  overflowWrap: isWordWrap ? 'break-word' : 'normal',
                  overflowX: isWordWrap ? 'hidden' : 'auto',
                }}
              />
            </div>
          </div>
        </div>
      )}

      <div className="zw-blog-editor-footer">
        <div className="zw-blog-editor-stats">
          <span>{wordCount} words</span>
          <span>{charCount} characters</span>
          <span>~{readingTime} min read</span>
          {isCodeView && <span style={{ color: '#0284c7', fontWeight: 600 }}>{codeLines.length} lines (HTML)</span>}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          {enableAutosave && onAutosave && (
            <div className="zw-blog-editor-autosave">
              <span className={`zw-autosave-dot ${isSaving ? 'saving' : ''}`} />
              <span>
                {isSaving
                  ? 'Autosaving changes...'
                  : lastSaved
                  ? `Saved at ${lastSaved.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
                  : 'All changes saved'}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});

BlogEditor.displayName = 'BlogEditor';
