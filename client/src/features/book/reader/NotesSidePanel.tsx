import { useState, useMemo } from 'react';
import { EpubCFI } from 'epubjs';
import type { HighlightColor } from './SelectionToolbar.js';
import './NotesSidePanel.css';

export interface TocItem {
  id: string;
  href: string;
  label: string;
  subitems?: TocItem[];
}

export interface HighlightItem {
  id: string;
  cfi_range: string;
  text: string;
  color: HighlightColor;
  chapter?: string | null;
  percentage?: number | null;
  created_at: string;
}

export interface BookmarkItem {
  id: string;
  cfi: string;
  label: string;
  percentage?: number | null;
  created_at: string;
}

export interface NoteItem {
  id: string;
  cfi: string;
  referenced_text: string;
  content: string;
  chapter?: string | null;
  percentage?: number | null;
  created_at: string;
}

export type PanelType = 'toc' | 'bookmarks' | 'notes';

const epubCfiInstance = new EpubCFI();

export function compareCfi(cfiA?: string | null, cfiB?: string | null): number {
  if (!cfiA && !cfiB) return 0;
  if (!cfiA) return 1;
  if (!cfiB) return -1;
  try {
    return epubCfiInstance.compare(cfiA, cfiB);
  } catch {
    return 0;
  }
}

interface TocTreeItemProps {
  item: TocItem;
  level: number;
  idx: number;
  onNavigateHref: (href: string) => void;
  onClose: () => void;
}

function TocTreeItem({
  item,
  level,
  idx,
  onNavigateHref,
  onClose,
}: TocTreeItemProps) {
  const [isOpen, setIsOpen] = useState(true);
  const hasSubitems = Boolean(item.subitems && item.subitems.length > 0);

  const handleClick = () => {
    if (item.href) {
      onNavigateHref(item.href);
      onClose();
    } else if (hasSubitems) {
      setIsOpen(prev => !prev);
    }
  };

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsOpen(prev => !prev);
  };

  return (
    <div className={`toc-tree-node level-${level}`}>
      <div
        className={`toc-item level-${level} ${hasSubitems ? 'has-children' : ''}`}
        style={{ paddingLeft: `${4 + level * 12}px` }}
        onClick={handleClick}
      >
        {hasSubitems && (
          <button
            type="button"
            className={`toc-toggle-btn ${isOpen ? 'open' : ''}`}
            onClick={handleToggle}
            title={isOpen ? 'Collapse' : 'Expand'}
          >
            <span className="toc-toggle-arrow">▸</span>
          </button>
        )}
        <span className="toc-label" title={item.label.trim() || `Chapter ${idx + 1}`}>
          {item.label.trim() || `Chapter ${idx + 1}`}
        </span>
      </div>

      {hasSubitems && isOpen && item.subitems && (
        <div className="toc-subtree">
          {item.subitems.map((sub, subIdx) => (
            <TocTreeItem
              key={sub.id || sub.href || `${level}-${idx}-${subIdx}`}
              item={sub}
              level={level + 1}
              idx={subIdx}
              onNavigateHref={onNavigateHref}
              onClose={onClose}
            />
          ))}
        </div>
      )}
    </div>
  );
}

interface NotesSidePanelProps {
  isOpen: boolean;
  activePanel: PanelType;
  onClose: () => void;
  // 数据
  toc: TocItem[];
  highlights: HighlightItem[];
  bookmarks: BookmarkItem[];
  notes: NoteItem[];
  // 事件
  onNavigateCfi: (cfi: string) => void;
  onNavigateHref: (href: string) => void;
  onNavigateHighlight?: (hl: HighlightItem) => void;
  onNavigateNote?: (note: NoteItem) => void;
  onDeleteHighlight: (id: string) => void;
  onDeleteBookmark: (id: string) => void;
  onDeleteNote: (id: string) => void;
}

export default function NotesSidePanel({
  isOpen,
  activePanel,
  onClose,
  toc,
  highlights,
  bookmarks,
  notes,
  onNavigateCfi,
  onNavigateHref,
  onNavigateHighlight,
  onNavigateNote,
  onDeleteHighlight,
  onDeleteBookmark,
  onDeleteNote,
}: NotesSidePanelProps) {
  // 划线与记录在 Notes 面板下的内部切换
  const [noteTab, setNoteTab] = useState<'highlights' | 'thoughts'>('highlights');
  // 划线颜色筛选
  const [colorFilter, setColorFilter] = useState<'all' | HighlightColor>('all');

  // 按文档位置（EpubCFI）严格升序排列
  const sortedHighlights = useMemo(() => {
    return [...highlights].sort((a, b) => compareCfi(a.cfi_range, b.cfi_range));
  }, [highlights]);

  const sortedNotes = useMemo(() => {
    return [...notes].sort((a, b) => compareCfi(a.cfi, b.cfi));
  }, [notes]);

  const sortedBookmarks = useMemo(() => {
    return [...bookmarks].sort((a, b) => compareCfi(a.cfi, b.cfi));
  }, [bookmarks]);

  if (!isOpen) return null;

  const filteredHighlights = colorFilter === 'all'
    ? sortedHighlights
    : sortedHighlights.filter(h => h.color === colorFilter);

  return (
    <div className="reader-side-panel-overlay" onClick={onClose}>
      <div className="reader-side-panel" onClick={(e) => e.stopPropagation()}>
        {/* Panel Header */}
        <div className="panel-header">
          <h3 className="panel-title">
            {activePanel === 'toc' && '📑 Table of Contents'}
            {activePanel === 'bookmarks' && '🔖 Bookmarks'}
            {activePanel === 'notes' && '📝 Notes & Highlights'}
          </h3>
          <button className="panel-close-btn" onClick={onClose} aria-label="Close panel">
            ✕
          </button>
        </div>

        {/* Panel Content */}
        <div className="panel-body">
          {/* ================= 1. 目录 (TOC) ================= */}
          {activePanel === 'toc' && (
            <div className="toc-list">
              {toc.length === 0 ? (
                <div className="panel-empty">No table of contents available</div>
              ) : (
                toc.map((item, idx) => (
                  <TocTreeItem
                    key={item.id || item.href || idx}
                    item={item}
                    level={0}
                    idx={idx}
                    onNavigateHref={onNavigateHref}
                    onClose={onClose}
                  />
                ))
              )}
            </div>
          )}

          {/* ================= 2. 书签 (Bookmarks) ================= */}
          {activePanel === 'bookmarks' && (
            <div className="bookmarks-list">
              {sortedBookmarks.length === 0 ? (
                <div className="panel-empty">
                  No bookmarks yet. Hover over the top-right corner to add a bookmark.
                </div>
              ) : (
                sortedBookmarks.map((bm) => (
                  <div
                    key={bm.id}
                    className="bookmark-card"
                    onClick={() => {
                      onNavigateCfi(bm.cfi);
                      onClose();
                    }}
                  >
                    <div className="bookmark-info">
                      <div className="bookmark-title-row">
                        <span className="bookmark-label">{bm.label}</span>
                        {bm.percentage !== null && bm.percentage !== undefined && (
                          <span className="bookmark-percentage">
                            {Math.round(bm.percentage * 100)}%
                          </span>
                        )}
                      </div>
                      <span className="bookmark-date">
                        {new Date(bm.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <button
                      className="panel-item-delete"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteBookmark(bm.id);
                      }}
                      title="Delete bookmark"
                    >
                      ×
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {/* ================= 3. 笔记与划线 (Notes) ================= */}
          {activePanel === 'notes' && (
            <div className="notes-panel-content">
              {/* 子 Tab 切换：划线 / 记录 */}
              <div className="notes-subtabs">
                <button
                  className={`subtab-btn ${noteTab === 'highlights' ? 'active' : ''}`}
                  onClick={() => setNoteTab('highlights')}
                >
                  Highlights ({sortedHighlights.length})
                </button>
                <button
                  className={`subtab-btn ${noteTab === 'thoughts' ? 'active' : ''}`}
                  onClick={() => setNoteTab('thoughts')}
                >
                  Thoughts ({sortedNotes.length})
                </button>
              </div>

              {/* --- 划线部分 --- */}
              {noteTab === 'highlights' && (
                <div className="highlights-section">
                  {/* 颜色筛选条 */}
                  <div className="color-filter-bar">
                    <button
                      className={`filter-chip ${colorFilter === 'all' ? 'active' : ''}`}
                      onClick={() => setColorFilter('all')}
                    >
                      All ({sortedHighlights.length})
                    </button>
                    {(['yellow', 'green', 'blue', 'pink', 'purple'] as HighlightColor[]).map((c) => {
                      const count = sortedHighlights.filter(h => h.color === c).length;
                      return (
                        <button
                          key={c}
                          type="button"
                          className={`filter-dot-btn ${colorFilter === c ? 'active' : ''}`}
                          onClick={() => setColorFilter(colorFilter === c ? 'all' : c)}
                          title={`${c.charAt(0).toUpperCase() + c.slice(1)} (${count})`}
                        >
                          <span className={`color-dot color-${c}`} />
                        </button>
                      );
                    })}
                  </div>

                  {/* 划线列表 */}
                  <div className="highlights-list">
                    {filteredHighlights.length === 0 ? (
                      <div className="panel-empty">No highlights found</div>
                    ) : (
                      filteredHighlights.map((hl) => (
                        <div
                          key={hl.id}
                          className={`highlight-card hl-border-${hl.color}`}
                          onClick={() => {
                            if (onNavigateHighlight) {
                              onNavigateHighlight(hl);
                            } else {
                              onNavigateCfi(hl.cfi_range);
                            }
                            onClose();
                          }}
                        >
                          <div className="highlight-text-wrap">
                            <p className="highlight-text font-english">“{hl.text}”</p>
                            {hl.chapter && (
                              <span className="highlight-chapter">{hl.chapter}</span>
                            )}
                          </div>
                          <button
                            className="panel-item-delete"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteHighlight(hl.id);
                            }}
                            title="Delete highlight"
                          >
                            ×
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* --- 记录/想法部分 --- */}
              {noteTab === 'thoughts' && (
                <div className="thoughts-section">
                  <div className="thoughts-list">
                    {sortedNotes.length === 0 ? (
                      <div className="panel-empty">No thoughts written yet</div>
                    ) : (
                      sortedNotes.map((note) => (
                        <div
                          key={note.id}
                          className="thought-card"
                          onClick={() => {
                            if (onNavigateNote) {
                              onNavigateNote(note);
                            } else {
                              onNavigateCfi(note.cfi);
                            }
                            onClose();
                          }}
                        >
                          {/* 评论对象/原文引用 */}
                          <div className="thought-quote">
                            <p className="thought-quote-text font-english">
                              {note.referenced_text}
                            </p>
                          </div>

                          {/* 记录内容 */}
                          <div className="thought-content">
                            <p className="thought-body">{note.content}</p>
                            <span className="thought-date">
                              {new Date(note.created_at).toLocaleDateString()}
                            </span>
                          </div>

                          <button
                            className="panel-item-delete"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteNote(note.id);
                            }}
                            title="Delete note"
                          >
                            ×
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
