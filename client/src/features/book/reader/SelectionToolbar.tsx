import { useState, useRef, useEffect } from 'react';
import './SelectionToolbar.css';

export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink' | 'purple';

export interface SelectionPosition {
  x: number;
  y: number;
  placement?: 'top' | 'bottom';
}

export interface ActiveNoteInfo {
  id: string;
  content: string;
  createdAt?: string;
  referencedText?: string;
}

interface SelectionToolbarProps {
  selectedText: string;
  cfiRange?: string;
  position: SelectionPosition;
  highlightId?: string | null;
  activeColor?: HighlightColor | null;
  activeNote?: ActiveNoteInfo | null;
  onClose: () => void;
  onHighlight: (color: HighlightColor) => void;
  onUpdateHighlightColor?: (color: HighlightColor) => void;
  onDeleteHighlight?: (id: string) => void;
  onSaveNote: (content: string) => void | Promise<void>;
  onUpdateNote?: (noteId: string, content: string) => void | Promise<void>;
  onDeleteNote?: (noteId: string) => void | Promise<void>;
  onLookupChunk: (text: string) => void;
  onAnalyzeSentence: (text: string) => void;
}

export default function SelectionToolbar({
  selectedText,
  position,
  highlightId,
  activeColor,
  activeNote,
  onClose,
  onHighlight,
  onUpdateHighlightColor,
  onDeleteHighlight,
  onSaveNote,
  onUpdateNote,
  onDeleteNote,
  onLookupChunk,
  onAnalyzeSentence,
}: SelectionToolbarProps) {
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showLookupMenu, setShowLookupMenu] = useState(false);
  const [copied, setCopied] = useState(false);
  
  // 笔记编辑态控制：如果点击了编辑/写想法，或者没有笔记时点击了 Note 按钮
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // 同步已有笔记内容到输入状态
  useEffect(() => {
    if (activeNote) {
      setNoteInput(activeNote.content);
    } else {
      setNoteInput('');
    }
  }, [activeNote]);

  // 当进入编辑状态时自动聚焦输入框
  useEffect(() => {
    if (isEditingNote && textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(
        textareaRef.current.value.length,
        textareaRef.current.value.length
      );
    }
  }, [isEditingNote]);

  // 复制到剪贴板
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(selectedText);
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
        if (!activeNote && !isEditingNote) {
          onClose();
        }
      }, 800);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = selectedText;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
        if (!activeNote && !isEditingNote) {
          onClose();
        }
      }, 800);
    }
  };

  // 点击外层窗口关闭
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, [onClose]);

  // 保存笔记（新建或更新）
  const handleSaveNoteSubmit = async () => {
    const trimmed = noteInput.trim();
    if (!trimmed || isSaving) return;

    setIsSaving(true);
    try {
      if (activeNote && onUpdateNote) {
        await onUpdateNote(activeNote.id, trimmed);
      } else {
        await onSaveNote(trimmed);
      }
      setIsEditingNote(false);
    } catch (err) {
      console.error('Failed to submit note:', err);
    } finally {
      setIsSaving(false);
    }
  };

  // 删除笔记
  const handleDeleteNoteClick = async () => {
    if (!activeNote || !onDeleteNote) return;
    try {
      await onDeleteNote(activeNote.id);
      setIsEditingNote(false);
      setNoteInput('');
    } catch (err) {
      console.error('Failed to delete note:', err);
    }
  };

  // 精准计算固定定位位置（限制在视口安全水平区域内，防止溢出屏幕右侧或盖住右侧侧边栏）
  const TOOLBAR_HALF_WIDTH = 190;
  const RIGHT_SIDEBAR_SAFE_ZONE = 80;
  const minX = TOOLBAR_HALF_WIDTH + 16;
  const maxX = Math.max(minX, window.innerWidth - RIGHT_SIDEBAR_SAFE_ZONE - TOOLBAR_HALF_WIDTH);

  const posX = Math.max(minX, Math.min(maxX, position.x));
  const posY = Math.max(60, position.y);
  const placement = position.placement || 'top';

  const style: React.CSSProperties = {
    top: `${posY}px`,
    left: `${posX}px`,
  };

  const hasNote = Boolean(activeNote && activeNote.content);

  return (
    <div
      className={`selection-toolbar-overlay placement-${placement} ${hasNote || isEditingNote ? 'has-note-card' : ''}`}
      ref={toolbarRef}
      style={style}
    >
      <div className="selection-toolbar-container">
        {/* 微信读书风格顶部标题与关闭栏 */}
        {(hasNote || isEditingNote) && (
          <div className="selection-toolbar-header">
            <div className="toolbar-header-title">
              <span className="header-icon">💭</span>
              <span>{activeNote ? 'My Note' : 'Add Note'}</span>
            </div>
            <button
              type="button"
              className="toolbar-close-btn"
              onClick={onClose}
              title="Close"
            >
              ✕
            </button>
          </div>
        )}

        {/* 核心快捷操作栏 */}
        <div className="selection-toolbar">
          {/* 1. 复制 */}
          <button
            type="button"
            className="toolbar-btn"
            onClick={handleCopy}
            title="Copy text"
          >
            <span className="toolbar-icon">{copied ? '✓' : '📋'}</span>
            <span className="toolbar-label">{copied ? 'Copied' : 'Copy'}</span>
          </button>

          {/* 2. 划线 / 改色 */}
          {highlightId ? (
            <button
              type="button"
              className={`toolbar-btn ${showColorPicker ? 'active' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                setShowColorPicker(!showColorPicker);
                setShowLookupMenu(false);
              }}
              title="Change highlight color"
            >
              <span className="toolbar-icon">🎨</span>
              <span className="toolbar-label">Color</span>
            </button>
          ) : (
            <button
              type="button"
              className={`toolbar-btn ${showColorPicker ? 'active' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                setShowColorPicker(!showColorPicker);
                setShowLookupMenu(false);
              }}
              title="Highlight text"
            >
              <span className="toolbar-icon">🖍️</span>
              <span className="toolbar-label">Highlight</span>
            </button>
          )}

          {/* 3. 写想法 / 查看编辑想法 */}
          <button
            type="button"
            className={`toolbar-btn ${hasNote || isEditingNote ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              setShowColorPicker(false);
              setShowLookupMenu(false);
              setIsEditingNote(prev => !prev);
            }}
            title={hasNote ? 'Edit note' : 'Write a note/thought'}
          >
            <span className="toolbar-icon">💭</span>
            <span className="toolbar-label">{hasNote ? 'Note' : 'Note'}</span>
          </button>

          {/* 4. 查询 */}
          <button
            type="button"
            className={`toolbar-btn ${showLookupMenu ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              setShowLookupMenu(!showLookupMenu);
              setShowColorPicker(false);
            }}
            title="Look up word or analyze sentence"
          >
            <span className="toolbar-icon">🔎</span>
            <span className="toolbar-label">Look Up</span>
          </button>

          {/* 5. 删除划线（若已有划线且无关联笔记时直接显示在工具栏） */}
          {highlightId && !hasNote && !isEditingNote && (
            <button
              type="button"
              className="toolbar-btn btn-danger-hover"
              onClick={() => {
                if (onDeleteHighlight) onDeleteHighlight(highlightId);
                onClose();
              }}
              title="Delete this highlight"
            >
              <span className="toolbar-icon">🗑️</span>
              <span className="toolbar-label">Delete</span>
            </button>
          )}
        </div>

        {/* 划线 5 色选择器 */}
        {showColorPicker && (
          <div className="color-picker-menu" onClick={(e) => e.stopPropagation()}>
            {(['yellow', 'green', 'blue', 'pink', 'purple'] as HighlightColor[]).map((c) => (
              <button
                key={c}
                type="button"
                className={`color-dot color-${c} ${activeColor === c ? 'selected' : ''}`}
                onClick={() => {
                  if (highlightId && onUpdateHighlightColor) {
                    onUpdateHighlightColor(c);
                  } else {
                    onHighlight(c);
                  }
                  setShowColorPicker(false);
                }}
                title={`${c} highlight`}
              />
            ))}
          </div>
        )}

        {/* 查询二级菜单 */}
        {showLookupMenu && (
          <div className="lookup-submenu" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="lookup-submenu-item"
              onClick={() => {
                onLookupChunk(selectedText);
                onClose();
              }}
            >
              <span className="submenu-icon">🔍</span>
              <div className="submenu-text">
                <span className="submenu-title">Look up chunk / word</span>
                <span className="submenu-desc">Contextual vocabulary lookup</span>
              </div>
            </button>
            <button
              type="button"
              className="lookup-submenu-item"
              onClick={() => {
                onAnalyzeSentence(selectedText);
                onClose();
              }}
            >
              <span className="submenu-icon">🧩</span>
              <div className="submenu-text">
                <span className="submenu-title">Analyze sentence</span>
                <span className="submenu-desc">Grammar & syntax breakdown</span>
              </div>
            </button>
          </div>
        )}

        {/* 微信读书风格：下半部分笔记卡片区域 */}
        {isEditingNote ? (
          <div className="wechat-note-card editing" onClick={(e) => e.stopPropagation()}>
            <div className="wechat-note-input-wrap">
              <textarea
                ref={textareaRef}
                className="wechat-note-textarea"
                rows={3}
                placeholder="Write your note or thoughts about this selection..."
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleSaveNoteSubmit();
                  }
                }}
              />
            </div>
            <div className="wechat-note-actions">
              <span className="wechat-note-shortcut-hint">⌘/Ctrl + Enter</span>
              <div className="wechat-note-btns-right">
                <button
                  type="button"
                  className="wechat-btn-cancel"
                  onClick={() => {
                    setIsEditingNote(false);
                    setNoteInput(activeNote?.content || '');
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="wechat-btn-save"
                  disabled={!noteInput.trim() || isSaving}
                  onClick={handleSaveNoteSubmit}
                >
                  {isSaving ? 'Saving...' : 'Save'}
                </button>
              </div>
            </div>
          </div>
        ) : hasNote ? (
          <div className="wechat-note-card display" onClick={(e) => e.stopPropagation()}>
            {/* 用户头像与身份标识 */}
            <div className="wechat-note-author-row">
              <div className="wechat-note-avatar">
                <span className="avatar-emoji">🌟</span>
              </div>
              <div className="wechat-note-author-info">
                <span className="author-name">My Notes</span>
                {activeNote?.createdAt && (
                  <span className="note-time">
                    {new Date(activeNote.createdAt).toLocaleDateString()}
                  </span>
                )}
              </div>
              <span className="wechat-note-badge">My Note</span>
            </div>

            {/* 笔记正文 */}
            <div className="wechat-note-body">
              <p className="wechat-note-content-text">{activeNote?.content}</p>
            </div>

            {/* 笔记卡片底部操作栏 */}
            <div className="wechat-note-footer-bar">
              <button
                type="button"
                className="wechat-footer-action-btn btn-delete"
                onClick={handleDeleteNoteClick}
                title="Delete this note"
              >
                <span className="action-icon">🗑️</span>
                <span>Delete</span>
              </button>

              <button
                type="button"
                className="wechat-footer-action-btn btn-edit"
                onClick={() => {
                  setNoteInput(activeNote?.content || '');
                  setIsEditingNote(true);
                }}
                title="Edit this note"
              >
                <span className="action-icon">✏️</span>
                <span>Edit</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
