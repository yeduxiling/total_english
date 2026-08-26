import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import ePub, { type Book as EpubBook, type Rendition } from 'epubjs';
import { safeFetchJson } from '../../../utils/api.js';
import { getMainTitle } from '../../../utils/bookTitle.js';
import { extractSentenceContext } from '../../../utils/sentenceExtractor.js';
import SelectionToolbar, { type HighlightColor, type SelectionPosition } from './SelectionToolbar.js';
import BookmarkZone from './BookmarkZone.js';
import NotesSidePanel, {
  type PanelType,
  type TocItem,
  type HighlightItem,
  type BookmarkItem,
  type NoteItem,
  compareCfi,
} from './NotesSidePanel.js';
import LookupPanel from './LookupPanel.js';
import SentenceAnalysisPanel from './SentenceAnalysisPanel.js';
import './ReaderTheme.css';
import './BookReaderPage.css';

// 递归与树形重构解析多层级 Table of Contents 目录项
function parseTocItems(items: any[]): TocItem[] {
  if (!items || !Array.isArray(items)) return [];

  // 1. 标准化当前层级的所有项，提取子项与元数据
  const normalized = items.map((item: any, idx: number) => {
    const rawChildren =
      item.subitems ||
      item.children ||
      item.items ||
      item.nodes ||
      item.subItems ||
      item.sub_items;

    const subitems =
      Array.isArray(rawChildren) && rawChildren.length > 0
        ? parseTocItems(rawChildren)
        : undefined;

    const rawLabel = item.label || item.title || item.name || item.text || '';
    const label =
      typeof rawLabel === 'string'
        ? rawLabel.replace(/\s+/g, ' ').trim()
        : `Chapter ${idx + 1}`;

    const id = String(item.id || item.href || idx);
    const href = String(item.href || item.src || item.url || '');
    const parent = item.parent ? String(item.parent) : undefined;

    return {
      id,
      href,
      label: label || `Chapter ${idx + 1}`,
      subitems,
      parent,
    };
  });

  // 2. 如果当前层级未自带嵌套 subitems，但包含 parent 节点指针，自动根据 parent 重构层级树
  const hasSubitemsAlready = normalized.some((i) => i.subitems && i.subitems.length > 0);
  const hasParentReferences = normalized.some((i) => Boolean(i.parent));

  if (!hasSubitemsAlready && hasParentReferences) {
    const idMap = new Map<string, TocItem>();
    const rootItems: TocItem[] = [];

    normalized.forEach((item) => {
      idMap.set(item.id, {
        id: item.id,
        href: item.href,
        label: item.label,
        subitems: [],
      });
    });

    normalized.forEach((item) => {
      const current = idMap.get(item.id)!;
      if (item.parent && idMap.has(item.parent)) {
        const parentItem = idMap.get(item.parent)!;
        if (!parentItem.subitems) {
          parentItem.subitems = [];
        }
        parentItem.subitems.push(current);
      } else {
        rootItems.push(current);
      }
    });

    const cleanEmptySubitems = (list: TocItem[]): TocItem[] => {
      return list.map((node) => ({
        id: node.id,
        href: node.href,
        label: node.label,
        subitems:
          node.subitems && node.subitems.length > 0
            ? cleanEmptySubitems(node.subitems)
            : undefined,
      }));
    };

    if (rootItems.length > 0) {
      return cleanEmptySubitems(rootItems);
    }
  }

  return normalized.map((item) => ({
    id: item.id,
    href: item.href,
    label: item.label,
    subitems: item.subitems,
  }));
}

interface BookDetails {
  id: string;
  title: string;
  author: string;
  cover_path: string | null;
  last_location: string | null;
  total_locations: number | null;
}

// 高精细抗锯齿矢量阅读进度饼图组件（适度放大版）
function ReadingProgressIcon({ percentage }: { percentage: number }) {
  const pct = Math.max(0, Math.min(1, percentage || 0));
  const r = 8;
  const cx = 10;
  const cy = 10;

  let pathD = '';
  if (pct > 0 && pct < 0.999) {
    const angle = pct * 360;
    const rad = ((angle - 90) * Math.PI) / 180;
    const x = cx + r * Math.cos(rad);
    const y = cy + r * Math.sin(rad);
    const largeArc = pct > 0.5 ? 1 : 0;
    pathD = `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${largeArc} 1 ${x} ${y} Z`;
  }

  return (
    <div
      className="reader-progress-pie-wrap"
      title={`Reading progress: ${Math.round(pct * 100)}%`}
    >
      <svg
        viewBox="0 0 20 20"
        width="20"
        height="20"
        className="reader-progress-svg"
      >
        {/* 背景圆底槽 */}
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="rgba(255, 255, 255, 0.06)"
          stroke="rgba(255, 255, 255, 0.22)"
          strokeWidth="1.3"
        />
        {/* 动态精确扇形进度 */}
        {pct >= 0.999 ? (
          <circle cx={cx} cy={cy} r={r} fill="#cbd5e1" />
        ) : pct > 0 ? (
          <path d={pathD} fill="#cbd5e1" />
        ) : null}
      </svg>
    </div>
  );
}

export default function BookReaderPage() {
  const { id: bookId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const viewerRef = useRef<HTMLDivElement>(null);

  // 书籍与阅读器状态
  const [bookData, setBookData] = useState<BookDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingText, setLoadingText] = useState('Loading e-book...');
  const [error, setError] = useState('');
  const [currentPercentage, setCurrentPercentage] = useState(0);
  const [currentCfi, setCurrentCfi] = useState<string>('');
  const [currentChapter] = useState<string>('');

  // 侧边栏与数据
  const [activePanel, setActivePanel] = useState<PanelType | null>(null);
  const activePanelRef = useRef<PanelType | null>(null);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [highlights, setHighlights] = useState<HighlightItem[]>([]);
  const highlightsRef = useRef<HighlightItem[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const notesRef = useRef<NoteItem[]>([]);
  const [isCurrentPageBookmarked, setIsCurrentPageBookmarked] = useState(false);

  // 选中文本与浮动工具栏
  const [selectedText, setSelectedText] = useState('');
  const [sentenceContext, setSentenceContext] = useState('');
  const [selectedCfiRange, setSelectedCfiRange] = useState('');
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null);
  const [selectionPosition, setSelectionPosition] = useState<SelectionPosition | null>(null);

  // 查找当前划线或选区关联的 Note
  const currentActiveNote = useMemo(() => {
    if (activeHighlightId) {
      const byHl = notes.find(n => (n as any).highlight_id === activeHighlightId || (n as any).highlightId === activeHighlightId);
      if (byHl) return byHl;
    }
    if (selectedCfiRange) {
      const byCfi = notes.find(n => n.cfi === selectedCfiRange);
      if (byCfi) return byCfi;
    }
    if (selectedText) {
      const byText = notes.find(n => n.referenced_text?.trim() === selectedText.trim());
      if (byText) return byText;
    }
    return null;
  }, [notes, activeHighlightId, selectedCfiRange, selectedText]);

  // 弹窗状态
  const [showLookupModal, setShowLookupModal] = useState(false);
  const [showAnalysisModal, setShowAnalysisModal] = useState(false);

  // EPUB.js 实例引用
  const epubBookRef = useRef<EpubBook | null>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const isHighlightClickedRef = useRef(false);
  const isMouseDownRef = useRef(false);
  const isTurningPageRef = useRef(false);
  const pendingSelectionRef = useRef<{ cfiRange: string; contents: any } | null>(null);

  // 同步更新 highlightsRef 与 notesRef 与 activePanelRef
  useEffect(() => {
    highlightsRef.current = highlights;
  }, [highlights]);

  useEffect(() => {
    notesRef.current = notes;
  }, [notes]);

  useEffect(() => {
    activePanelRef.current = activePanel;
  }, [activePanel]);

  // 辅助函数：打开已有划线的工具栏（优先从可见 iframe 的 SVG / DOM 节点获取高精细屏幕坐标）
  const openToolbarForHighlight = useCallback((hl: HighlightItem, e?: MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    isHighlightClickedRef.current = true;
    setTimeout(() => {
      isHighlightClickedRef.current = false;
    }, 400);

    let posX = 0;
    let targetTop = 0;
    let targetBottom = 0;

    const iframes = viewerRef.current?.querySelectorAll('iframe') || [];
    let activeIframe: HTMLIFrameElement | null = null;
    let iframeRect = { top: 0, left: 0, width: 0, height: 0 };

    if (iframes.length > 0) {
      activeIframe = iframes[0] as HTMLIFrameElement;
      const r = activeIframe.getBoundingClientRect();
      iframeRect = { top: r.top, left: r.left, width: r.width, height: r.height };
    }

    // 1. 如果有鼠标点击事件，先根据点击坐标计算初步基准
    if (e && typeof e.clientX === 'number' && typeof e.clientY === 'number' && (e.clientX > 0 || e.clientY > 0)) {
      const isFromIframe = (e.view !== window || (e.target && (e.target as Node).ownerDocument !== document)) && activeIframe;
      const baseLeft = isFromIframe ? iframeRect.left : 0;
      const baseTop = isFromIframe ? iframeRect.top : 0;
      posX = baseLeft + e.clientX;
      targetTop = baseTop + e.clientY - 14;
      targetBottom = baseTop + e.clientY + 14;
    }

    // 2. 通过 rendition.getRange 获取当前划线在可见视图内的精确 client rect
    if (hl.cfi_range) {
      try {
        const range = renditionRef.current?.getRange(hl.cfi_range);
        if (range) {
          const rects = range.getClientRects();
          const doc = range.startContainer?.ownerDocument || range.commonAncestorContainer?.ownerDocument;
          const ifrEl = (doc?.defaultView?.frameElement || activeIframe) as HTMLElement | null;
          const ifrR = ifrEl ? ifrEl.getBoundingClientRect() : iframeRect;

          // 找出当前点击位置所在行或当前可见屏幕列范围内的 rect
          let bestRect: DOMRect | null = null;
          for (let i = 0; i < rects.length; i++) {
            const r = rects[i];
            if (r.width > 0 && r.height > 0) {
              if (e && e.clientX >= r.left - 8 && e.clientX <= r.right + 8) {
                bestRect = r;
                break;
              }
              if (!bestRect && ifrEl && r.left >= 0 && r.left < ifrEl.clientWidth) {
                bestRect = r;
              }
            }
          }
          if (!bestRect && rects.length > 0) {
            bestRect = rects[0];
          }

          if (bestRect && (bestRect.width > 0 || bestRect.height > 0)) {
            posX = ifrR.left + bestRect.left + bestRect.width / 2;
            targetTop = ifrR.top + bestRect.top;
            targetBottom = ifrR.top + bestRect.bottom;
          }
        }
      } catch {}
    }

    // 3. 回退：通过 findRangeByText 在当前章节 DOM 中匹配文本坐标
    if (!posX && hl.text && activeIframe?.contentDocument?.body) {
      try {
        const textRange = findRangeByText(activeIframe.contentDocument.body, hl.text);
        if (textRange) {
          const rect = textRange.getBoundingClientRect();
          if (rect.width > 0 || rect.height > 0) {
            posX = iframeRect.left + rect.left + rect.width / 2;
            targetTop = iframeRect.top + rect.top;
            targetBottom = iframeRect.top + rect.bottom;
          }
        }
      } catch {}
    }

    // 4. 终极兜底：如果依然无法计算坐标，在阅读器卡片中央偏上展示
    if (!posX) {
      const cardRect = viewerRef.current?.getBoundingClientRect();
      if (cardRect) {
        posX = cardRect.left + cardRect.width / 2;
        targetTop = cardRect.top + cardRect.height * 0.35;
        targetBottom = targetTop + 40;
      }
    }

    // 微信读书逻辑：顶部空间不足时翻转到正下方，否则在正上方居中
    const isTopEdge = targetTop < 130;
    const placement: 'top' | 'bottom' = isTopEdge ? 'bottom' : 'top';
    const posY = isTopEdge ? targetBottom : targetTop;

    setSelectedText(hl.text);
    setSelectedCfiRange(hl.cfi_range);
    setActiveHighlightId(hl.id);
    if (posX > 0) {
      setSelectionPosition({ x: posX, y: posY, placement });
    }
  }, []);

// 智能高精度文本范围查找：在 DOM 树中定位纯文本节点，确保 Range 起止都在 TEXT_NODE 上，生成精准的多行 ClientRects
function findRangeByText(root: Node, textToFind: string): Range | null {
  if (!textToFind || !textToFind.trim()) return null;
  const doc = root.ownerDocument || (root.nodeType === Node.DOCUMENT_NODE ? (root as Document) : document);

  const normalize = (s: string) =>
    s
      .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
      .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/\s+/g, ' ')
      .trim();

  const searchNorm = normalize(textToFind);
  if (!searchNorm) return null;

  // 遍历所有非空的 TEXT_NODE，过滤掉 script/style/svg 标签
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node: Node) => {
      const val = node.nodeValue || '';
      if (!val) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (parent && (parent.tagName === 'SCRIPT' || parent.tagName === 'STYLE' || parent.tagName === 'SVG')) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let fullText = '';
  const nodeOffsets: { node: Text; start: number; end: number; rawText: string }[] = [];

  let currentNode = walker.nextNode();
  while (currentNode) {
    const textNode = currentNode as Text;
    const val = textNode.nodeValue || '';
    if (val.length > 0) {
      nodeOffsets.push({
        node: textNode,
        start: fullText.length,
        end: fullText.length + val.length,
        rawText: val,
      });
      fullText += val;
    }
    currentNode = walker.nextNode();
  }

  if (fullText.length === 0 || nodeOffsets.length === 0) return null;

  let matchStart = -1;
  let matchEnd = -1;

  // 1. 直接全字符串精确查找
  const directIdx = fullText.indexOf(textToFind);
  if (directIdx !== -1) {
    matchStart = directIdx;
    matchEnd = directIdx + textToFind.length;
  }

  // 2. 如果直接查找失败，使用去标点/空白归一化查找
  if (matchStart === -1) {
    const normFull = normalize(fullText);
    const normIdx = normFull.indexOf(searchNorm);
    if (normIdx !== -1) {
      const prefix = searchNorm.slice(0, Math.min(25, searchNorm.length));
      for (let i = 0; i <= fullText.length - 1; i++) {
        if (normalize(fullText.slice(i, i + prefix.length + 15)).startsWith(prefix)) {
          matchStart = i;
          const suffix = searchNorm.slice(-Math.min(25, searchNorm.length));
          for (let j = matchStart + searchNorm.length - 15; j <= fullText.length; j++) {
            if (normalize(fullText.slice(matchStart, j)).endsWith(suffix)) {
              matchEnd = j;
              break;
            }
          }
          if (matchEnd === -1) {
            matchEnd = Math.min(fullText.length, matchStart + textToFind.length);
          }
          break;
        }
      }
    }
  }

  // 3. 兜底：前缀 15 字符模糊匹配
  if (matchStart === -1 && textToFind.length >= 10) {
    const snippet = normalize(textToFind.slice(0, 15));
    for (let i = 0; i <= fullText.length - 15; i++) {
      if (normalize(fullText.slice(i, i + 25)).includes(snippet)) {
        matchStart = i;
        matchEnd = Math.min(fullText.length, matchStart + textToFind.length);
        break;
      }
    }
  }

  if (matchStart === -1 || matchEnd <= matchStart) return null;

  // 根据 matchStart 和 matchEnd 精确定位起止 Text 节点及其 offset
  let startNode: Text | null = null;
  let startOffset = 0;
  let endNode: Text | null = null;
  let endOffset = 0;

  for (const info of nodeOffsets) {
    if (!startNode && matchStart >= info.start && matchStart < info.end) {
      startNode = info.node;
      startOffset = matchStart - info.start;
    }
    if (matchEnd > info.start && matchEnd <= info.end) {
      endNode = info.node;
      endOffset = matchEnd - info.start;
    }
  }

  // 边界保护：若 matchStart 刚好等于最后一个节点的 end
  if (!startNode && nodeOffsets.length > 0 && matchStart === nodeOffsets[nodeOffsets.length - 1].end) {
    const last = nodeOffsets[nodeOffsets.length - 1];
    startNode = last.node;
    startOffset = last.rawText.length;
  }
  // 边界保护：若 matchEnd 刚好等于最后一个节点的 end 或超出
  if (!endNode && nodeOffsets.length > 0 && matchEnd >= nodeOffsets[nodeOffsets.length - 1].start) {
    const last = nodeOffsets[nodeOffsets.length - 1];
    endNode = last.node;
    endOffset = Math.min(last.rawText.length, matchEnd - last.start);
  }

  if (startNode && endNode && startNode.nodeType === Node.TEXT_NODE && endNode.nodeType === Node.TEXT_NODE) {
    const range = doc.createRange();
    range.setStart(startNode, Math.max(0, Math.min(startOffset, startNode.nodeValue?.length || 0)));
    range.setEnd(endNode, Math.max(0, Math.min(endOffset, endNode.nodeValue?.length || 0)));
    if (!range.collapsed) {
      return range;
    }
  }

  return null;
}

  // 辅助函数：使用 EPUB.js 原生 annotations 系统进行非破坏性高亮渲染
  const applyDomHighlight = useCallback((hl: HighlightItem) => {
    if (!renditionRef.current || !hl.cfi_range) return;
    try {
      const rendition = renditionRef.current;
      rendition.annotations.remove(hl.cfi_range, 'highlight');
      rendition.annotations.remove(hl.cfi_range, 'underline');

      const colorMap: Record<string, { fill: string; stroke: string }> = {
        yellow: { fill: '#facc14', stroke: '#FFE600' },
        green: { fill: '#4ade80', stroke: '#00FF66' },
        blue: { fill: '#60a5fa', stroke: '#00E5FF' },
        pink: { fill: '#f472b6', stroke: '#FF00AA' },
        purple: { fill: '#c084fc', stroke: '#D500FF' },
      };
      const colors = colorMap[hl.color || 'yellow'] || colorMap.yellow;

      rendition.annotations.add(
        'underline',
        hl.cfi_range,
        { id: hl.id, color: hl.color || 'yellow', text: hl.text },
        (e: MouseEvent) => {
          const target = e.target as Element | null;
          const tagName = target?.tagName?.toLowerCase();
          // 仅当用户精确点击在 SVG 的 rect 或 line 元素上时才触发
          if (tagName === 'rect' || tagName === 'line') {
            openToolbarForHighlight(hl, e);
          }
        },
        `epubjs-hl-${hl.color || 'yellow'}`,
        {
          fill: colors.fill,
          'fill-opacity': '0.15',
          stroke: colors.stroke,
          'stroke-width': '2.5px',
          'mix-blend-mode': 'screen'
        }
      );
    } catch (err) {
      console.warn('Failed to add annotation highlight:', err);
    }
  }, [openToolbarForHighlight]);

  // 全量挂载高亮划线与想法笔记
  const applyAllHighlightsAndNotes = useCallback(() => {
    if (!renditionRef.current) return;
    if (highlightsRef.current && highlightsRef.current.length > 0) {
      highlightsRef.current.forEach((hl) => {
        applyDomHighlight(hl);
      });
    }
  }, [applyDomHighlight]);

  // 当 highlights 或 notes 状态加载完毕或更新时，自动挂载到当前 rendition 的 DOM 中
  useEffect(() => {
    highlightsRef.current = highlights;
    notesRef.current = notes;
    applyAllHighlightsAndNotes();
  }, [highlights, notes, applyAllHighlightsAndNotes]);

  // 1. 获取书籍详情与标注数据（按文档出现顺序自动排序）
  const fetchBookAndAnnotations = useCallback(async () => {
    if (!bookId) return;
    try {
      const [book, hls, bms, nts] = await Promise.all([
        safeFetchJson<BookDetails>(`/api/books/${bookId}`),
        safeFetchJson<HighlightItem[]>(`/api/books/${bookId}/highlights`),
        safeFetchJson<BookmarkItem[]>(`/api/books/${bookId}/bookmarks`),
        safeFetchJson<NoteItem[]>(`/api/books/${bookId}/notes`),
      ]);
      setBookData(book);
      setHighlights(hls ? hls.sort((a, b) => compareCfi(a.cfi_range, b.cfi_range)) : []);
      setBookmarks(bms ? bms.sort((a, b) => compareCfi(a.cfi, b.cfi)) : []);
      setNotes(nts ? nts.sort((a, b) => compareCfi(a.cfi, b.cfi)) : []);
    } catch (err: any) {
      setError(err.message || 'Failed to load book');
      setLoading(false);
    }
  }, [bookId]);

  useEffect(() => {
    fetchBookAndAnnotations();
  }, [fetchBookAndAnnotations]);

  // 2. 初始化与挂载 EPUB 阅读器（使用 ArrayBuffer 内存直读方案）
  useEffect(() => {
    if (!bookId || !viewerRef.current || !bookData) return;

    let isMounted = true;
    let fallbackTimer: any = null;

    const loadBook = async () => {
      try {
        setLoadingText('Downloading e-book...');
        const response = await fetch(`/api/books/${bookId}/file`);
        if (!response.ok) {
          throw new Error(`Failed to load EPUB file (HTTP ${response.status})`);
        }
        const arrayBuffer = await response.arrayBuffer();

        if (!isMounted || !viewerRef.current) return;

        setLoadingText('Rendering pages...');
        // 从 ArrayBuffer 内存直接解析，避免网络延迟和 URL 内部解析失败
        const book = ePub(arrayBuffer);
        epubBookRef.current = book;

        const rendition = book.renderTo(viewerRef.current, {
          width: '100%',
          height: '100%',
          flow: 'paginated',
          spread: 'always', // 微信读书左右双栏分屏模式
          allowScriptedContent: true,
        });
        renditionRef.current = rendition;

        // 彻底修复 EPUB.js 在 spread 双栏分栏模式下最后一页/最后一段被误判跳章丢页的底层缺陷
        const manager = (rendition as any).manager;
        if (manager) {
          const origNext = manager.next.bind(manager);
          const origPrev = manager.prev.bind(manager);

          manager.next = function () {
            if (!this.views || !this.views.length) return Promise.resolve();

            if (this.isPaginated && this.settings.axis === "horizontal") {
              const container = this.container;
              if (container) {
                const currentScroll = container.scrollLeft;
                const maxScroll = container.scrollWidth - container.offsetWidth;

                // 只要当前章节右侧还有超过 3px 的内容未完全展示，就继续平移展示，绝不粗暴跳章丢内容！
                if (currentScroll < maxScroll - 3) {
                  const step = this.layout?.delta || container.offsetWidth;
                  const targetScroll = Math.min(maxScroll, currentScroll + step);
                  this.scrollTo(targetScroll, 0, true);
                  return Promise.resolve();
                }
              }
            }
            // 当前章节确实已完全读到末尾，才翻入下一章节
            return origNext();
          };

          manager.prev = function () {
            if (!this.views || !this.views.length) return Promise.resolve();

            if (this.isPaginated && this.settings.axis === "horizontal") {
              const container = this.container;
              if (container) {
                const currentScroll = container.scrollLeft;

                // 只要当前章节左侧还有未展示的内容，向前平移
                if (currentScroll > 3) {
                  const step = this.layout?.delta || container.offsetWidth;
                  const targetScroll = Math.max(0, currentScroll - step);
                  this.scrollTo(targetScroll, 0, true);
                  return Promise.resolve();
                }
              }
            }
            // 当前章节确实已到达开头，翻回上一章节的末尾
            return origPrev();
          };
        }

        // 暗色主题注入（强制高对比度清晰浅白 #f1f5f9，sans-serif 现代无衬线阅读字体 22px / 500 字重，消除 EPUB 自带的深黑内联颜色）
        rendition.themes.register('dark', {
          '*': {
            'color': '#f1f5f9 !important',
            'font-family': "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji' !important",
            'font-weight': '500 !important',
          },
          body: {
            background: 'transparent !important',
            color: '#f1f5f9 !important',
            'font-family': "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji' !important",
            'font-size': '22px !important',
            'font-weight': '500 !important',
            'line-height': '1.8 !important',
            padding: '16px 0 !important',
            'letter-spacing': '0.015em !important',
          },
          // 彻底解决首字下沉 (Drop Cap) 浮动漂移悬空问题
          '.dropcap, .drop-cap, .initial, .first-letter, span[class*="dropcap"], span[class*="initial"], span[class*="lettrine"], [class*="drop-cap"]': {
            'float': 'none !important',
            'display': 'inline !important',
            'font-size': '1.25em !important',
            'line-height': '1 !important',
            'vertical-align': 'baseline !important',
            'margin': '0 !important',
            'padding': '0 !important',
            'position': 'static !important',
          },
          // 封面与章节标题强制居中且清除首行缩进
          'h1, h2, h3, h4, h5, h6, .title, .book-title, .chapter-title, .booktitle, [class*="title"]': {
            color: '#ffffff !important',
            'font-family': "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji' !important",
            'font-weight': '700 !important',
            'text-align': 'center !important',
            'margin-left': 'auto !important',
            'margin-right': 'auto !important',
            'text-indent': '0 !important',
            'margin-top': '0.8em !important',
            'margin-bottom': '0.4em !important',
            'width': '100% !important',
            'display': 'block !important',
          },
          'p, span, div, li, em, blockquote, dt, dd': {
            color: '#f1f5f9 !important',
            'font-family': "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji' !important",
            'font-weight': '500 !important',
            'line-height': '1.8 !important',
          },
          'strong, b': {
            color: '#ffffff !important',
            'font-family': "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji' !important",
            'font-weight': '700 !important',
          },
          'p': {
            'margin-top': '0 !important',
            'margin-bottom': '0.65em !important',
            'text-align': 'justify !important',
            'font-size': '22px !important',
            'font-weight': '500 !important',
          },
          a: {
            color: '#93c5fd !important',
            'text-decoration': 'none !important',
          },
          img: {
            'max-width': '85% !important',
            'max-height': '75% !important',
            'object-fit': 'contain !important',
            display: 'block !important',
            margin: '12px auto !important',
          },
          '::selection': {
            background: 'rgba(99, 102, 241, 0.45) !important',
          },
          // 容器 SVG 禁止捕获指针，rect 与 line 允许交互手型
          'svg.epubjs-annotations, .epubjs-annotations, svg.epubjs-annotations g, .epubjs-annotations g': {
            'pointer-events': 'none !important',
          },
          '.reader-highlight, .epubjs-hl, svg.epubjs-hl, svg.epubjs-hl rect, svg.epubjs-hl line, span.reader-highlight, [class*="reader-highlight"], [class*="epubjs-hl"] rect, [class*="epubjs-hl"] line': {
            'cursor': 'pointer !important',
            'pointer-events': 'auto !important',
          },
        });
        rendition.themes.select('dark');
        try {
          rendition.themes.fontSize('22px');
          rendition.themes.font("-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif");
        } catch {}

        // 恢复最后一次阅读进度（优先使用 localStorage 实时最新进度，兜底使用数据库记录，绝不跳转至书签）
        const localSavedCfi = localStorage.getItem(`reader_last_cfi_${bookId}`);
        const initialLocation = localSavedCfi || bookData.last_location || undefined;

        rendition.display(initialLocation)
          .then(() => {
            if (!isMounted) return;
            if (initialLocation) {
              // 等待双栏排版与字体回流稳定后，执行精准复位，并在完全就绪后才解除 Loading，彻底消除第 1 页残影
              setTimeout(() => {
                if (isMounted) {
                  if (renditionRef.current) {
                    try {
                      renditionRef.current.display(initialLocation).catch(() => {});
                    } catch {}
                  }
                  setTimeout(() => {
                    if (isMounted) setLoading(false);
                  }, 80);
                }
              }, 120);
            } else {
              setLoading(false);
            }
          })
          .catch((displayErr) => {
            console.warn('CFI display fallback to start:', displayErr);
            rendition.display().then(() => {
              if (isMounted) setLoading(false);
            });
          });

        // 兜底保护：若 2.5 秒内由于特殊 EPUB 未触发 resolve，也强制关闭 loading 遮罩
        fallbackTimer = setTimeout(() => {
          if (isMounted && loading) {
            setLoading(false);
          }
        }, 2500);

        // 目录解析（多层级递归与扁平转树容错）
        const extractTocFromNav = (nav: any) => {
          if (!isMounted) return;
          const rawToc =
            nav?.toc ||
            (Array.isArray(nav) ? nav : []) ||
            (book as any).navigation?.toc ||
            (book as any).toc ||
            [];
          if (rawToc && rawToc.length > 0) {
            const parsedToc = parseTocItems(rawToc);
            if (parsedToc.length > 0) {
              setToc(parsedToc);
            }
          }
        };

        book.loaded.navigation.then(extractTocFromNav).catch(() => {});
        book.ready.then(() => {
          extractTocFromNav((book as any).navigation);
        }).catch(() => {});

        // 后台生成 Locations (用于计算精确百分比)
        book.ready.then(() => {
          return book.locations.generate(1000);
        }).then(() => {
          if (rendition.location) {
            const currentLoc = rendition.currentLocation() as any;
            if (currentLoc && book.locations) {
              const pct = book.locations.percentageFromCfi(currentLoc.start.cfi);
              setCurrentPercentage(pct || 0);
            }
          }
        }).catch(() => {});

        // 视图渲染事件：每次新章节/视图挂载完成，确保所有划线与笔记立刻以 DOM mark 形式完美呈现
        rendition.on('rendered', () => {
          applyAllHighlightsAndNotes();
        });

        // 位置变更事件 (翻页/进度上报：LocalStorage + 数据库 双重即时保存)
        rendition.on('relocated', (location: any) => {
          if (!isMounted || !location) return;
          setSelectionPosition(null);
          setActiveHighlightId(null);

          // 重新同步挂载当前可见页面的 DOM 高亮与 💭 气泡
          applyAllHighlightsAndNotes();

          let startCfi = location.start?.cfi;
          if (!startCfi && (rendition as any).currentLocation) {
            const cur = (rendition as any).currentLocation() as any;
            startCfi = cur?.start?.cfi;
          }

          if (startCfi) {
            setCurrentCfi(startCfi);

            // 1. 同步写入本地 LocalStorage，保证刷新即刻恢复
            try {
              localStorage.setItem(`reader_last_cfi_${bookId}`, startCfi);
            } catch {}

            // 计算阅读百分比
            if (book.locations && book.locations.length() > 0) {
              const pct = book.locations.percentageFromCfi(startCfi);
              setCurrentPercentage(pct || 0);
            }

            // 2. 异步上报后端数据库持久化
            safeFetchJson(`/api/books/${bookId}/progress`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ lastLocation: startCfi }),
            }).catch(() => {});
          }
        });

        // 辅助函数：为选区结算并计算微信读书风格的智能居中与防遮挡坐标
        const showToolbarForSelection = (cfiRange: string, contents: any) => {
          if (!isMounted || !contents?.window) return;
          const selection = contents.window.getSelection();
          if (!selection || selection.isCollapsed) return;

          const text = selection.toString().trim();
          if (!text) return;

          const range = selection.getRangeAt(0);
          const rect = range.getBoundingClientRect();

          // 获取当前 EPUB 内部 iframe 元素相对于顶级窗口的屏幕坐标
          const iframeEl = (contents.document?.defaultView?.frameElement || viewerRef.current?.querySelector('iframe')) as HTMLElement | null;
          const iframeRect = iframeEl
            ? iframeEl.getBoundingClientRect()
            : (viewerRef.current?.getBoundingClientRect() || { top: 0, left: 0 });

          const posX = iframeRect.left + rect.left + rect.width / 2;
          const targetTop = iframeRect.top + rect.top;
          const targetBottom = iframeRect.top + rect.bottom;

          // 微信读书逻辑：所选内容包含页面顶部（上方空间 < 130px）时翻转到正下方展示，否则在正上方居中展示
          const isTopEdge = targetTop < 130;
          const placement: 'top' | 'bottom' = isTopEdge ? 'bottom' : 'top';
          const posY = isTopEdge ? targetBottom : targetTop;

          // 智能提取包含选区单词的完整英文句子
          const fullSentence = extractSentenceContext(selection, text);

          setSelectedText(text);
          setSentenceContext(fullSentence);
          setSelectedCfiRange(cfiRange);
          setActiveHighlightId(null);
          setSelectionPosition({ x: posX, y: posY, placement });
        };

        // 监听 iframe 内部键盘事件、拖拽选区与点击事件
        rendition.hooks.content.register((contents: any) => {
          if (!contents || !contents.document) return;

          // 0. 拦截并增强 contents.range，实现对复杂/异常 CFI 的智能文本回退容错，确保高亮 100% 成功渲染
          const origRange = contents.range.bind(contents);
          contents.range = function (cfiInput: any, ignoreClass?: string) {
            const cfiStr = typeof cfiInput === 'string' ? cfiInput : (cfiInput?.str || cfiInput?.toString?.() || '');
            
            // 1. 尝试 EPUB.js 原生解析
            try {
              const r = origRange(cfiInput, ignoreClass);
              if (r && !r.collapsed) {
                const rects = r.getClientRects();
                if (rects && rects.length > 0) {
                  return r;
                }
              }
            } catch (err) {
              // 捕获 EPUB.js 原生解析异常
            }

            // 2. 原生解析失败：通过文本内容在当前章节 DOM 的纯文本节点中智能定位高精度 Range
            const allHls = highlightsRef.current || [];
            const allNotes = notesRef.current || [];
            const matchedHl = allHls.find((h) => h.cfi_range === cfiStr || (cfiStr && h.cfi_range.includes(cfiStr))) ||
              allNotes.find((n) => n.cfi === cfiStr || (cfiStr && n.cfi.includes(cfiStr)));

            const searchText = matchedHl ? ((matchedHl as HighlightItem).text || (matchedHl as NoteItem).referenced_text) : null;
            if (searchText && contents.document?.body) {
              const foundRange = findRangeByText(contents.document.body, searchText);
              if (foundRange) return foundRange;
            }

            // 尝试遍历所有高亮项进行文本匹配
            for (const hl of allHls) {
              if (hl.text && contents.document?.body) {
                const foundRange = findRangeByText(contents.document.body, hl.text);
                if (foundRange) return foundRange;
              }
            }

            // 3. 兜底返回安全的折叠纯文本 Range（0 个 rects），防止 marks-pane 抛出 null 错误，且绝不绘制任何 block 矩形
            try {
              const firstTextNode = contents.document?.querySelector('p, div, span, body')?.firstChild;
              if (firstTextNode && firstTextNode.nodeType === Node.TEXT_NODE) {
                const safeRange = contents.document.createRange();
                safeRange.setStart(firstTextNode, 0);
                safeRange.setEnd(firstTextNode, 0);
                return safeRange;
              }
            } catch {}

            return null;
          };

          // 1. 动态向 iframe head 注入强制 Sans-serif 字体排版与 EPUB.js annotations SVG 高亮样式
          try {
            const doc = contents?.document;
            if (doc && doc.head) {
              let styleEl = doc.getElementById('epubjs-forced-typography-and-highlights') as HTMLStyleElement | null;
              if (!styleEl) {
                const newStyle = doc.createElement('style') as HTMLStyleElement;
                newStyle.id = 'epubjs-forced-typography-and-highlights';
                doc.head.appendChild(newStyle);
                styleEl = newStyle;
              }
              styleEl.textContent = `
              /* 强制全局无衬线现代阅读字体、22px 舒适大字号与 500 加粗字重 */
              html, body, div, p, span, a, em, strong, b, i, small, strike, sub, sup,
              h1, h2, h3, h4, h5, h6, blockquote, pre, code,
              dl, dt, dd, ol, ul, li, section, article, header, footer, nav,
              table, tr, td, th, tbody, thead, tfoot,
              [class], [id] {
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif, "Apple Color Emoji", "Segoe UI Emoji" !important;
              }
              html {
                font-size: 22px !important;
              }
              body {
                font-size: 22px !important;
                font-weight: 500 !important;
                line-height: 1.8 !important;
                color: #f1f5f9 !important;
                background-color: transparent !important;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif, "Apple Color Emoji", "Segoe UI Emoji" !important;
                -webkit-font-smoothing: antialiased !important;
                -moz-osx-font-smoothing: grayscale !important;
                text-rendering: optimizeLegibility !important;
                letter-spacing: 0.015em !important;
              }
              p, li, dd, dt, blockquote, span, div {
                font-size: 22px !important;
                line-height: 1.8 !important;
                font-weight: 500 !important;
                color: #f1f5f9 !important;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif, "Apple Color Emoji", "Segoe UI Emoji" !important;
              }
              p {
                margin-top: 0 !important;
                margin-bottom: 0.65em !important;
              }
              b, strong {
                font-weight: 700 !important;
                color: #ffffff !important;
              }
              h1, h2, h3, h4, h5, h6 {
                color: #ffffff !important;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif, "Apple Color Emoji", "Segoe UI Emoji" !important;
                font-weight: 700 !important;
                text-align: center !important;
                text-indent: 0 !important;
              }
              h1 { font-size: 1.6em !important; margin: 1em 0 0.6em !important; }
              h2 { font-size: 1.4em !important; margin: 0.9em 0 0.5em !important; }
              h3 { font-size: 1.25em !important; margin: 0.8em 0 0.4em !important; }
              h4, h5, h6 { font-size: 1.1em !important; margin: 0.7em 0 0.3em !important; }

              /* EPUB.js 官方 SVG 注解图层样式 (容器 strict pointer-events: none，鲜艳高饱和底色 + 实体下划线) */
              svg.epubjs-annotations,
              .epubjs-annotations,
              svg.epubjs-annotations g,
              .epubjs-annotations g {
                position: absolute !important;
                top: 0 !important;
                left: 0 !important;
                pointer-events: none !important;
                z-index: 10 !important;
              }
              .epubjs-hl,
              .epubjs-hl rect,
              [class*="epubjs-hl"] rect {
                cursor: pointer !important;
                pointer-events: auto !important;
                rx: 3px !important;
                ry: 3px !important;
                transition: opacity 0.15s ease, fill-opacity 0.15s ease !important;
                mix-blend-mode: screen !important;
              }
              [class*="epubjs-hl"]:hover rect {
                fill-opacity: 0.3 !important;
              }
              .epubjs-hl line,
              [class*="epubjs-hl"] line {
                cursor: pointer !important;
                pointer-events: auto !important;
                stroke-width: 3.5px !important;
                stroke-linecap: round !important;
                mix-blend-mode: normal !important;
                opacity: 1.0 !important;
              }
              [class*="epubjs-hl-yellow"] rect, .hl-yellow rect {
                fill: #665c19 !important;
                fill-opacity: 0.8 !important;
              }
              [class*="epubjs-hl-yellow"] line, .hl-yellow line {
                stroke: #FFE600 !important;
              }
              [class*="epubjs-hl-green"] rect, .hl-green rect {
                fill: #1b5e34 !important;
                fill-opacity: 0.8 !important;
              }
              [class*="epubjs-hl-green"] line, .hl-green line {
                stroke: #00FF66 !important;
              }
              [class*="epubjs-hl-blue"] rect, .hl-blue rect {
                fill: #1a4373 !important;
                fill-opacity: 0.8 !important;
              }
              [class*="epubjs-hl-blue"] line, .hl-blue line {
                stroke: #00E5FF !important;
              }
              [class*="epubjs-hl-pink"] rect, .hl-pink rect {
                fill: #6e1b43 !important;
                fill-opacity: 0.8 !important;
              }
              [class*="epubjs-hl-pink"] line, .hl-pink line {
                stroke: #FF00AA !important;
              }
              [class*="epubjs-hl-purple"] rect, .hl-purple rect {
                fill: #4a2273 !important;
                fill-opacity: 0.8 !important;
              }
              [class*="epubjs-hl-purple"] line, .hl-purple line {
                stroke: #D500FF !important;
              }
              .web-reader-hl {
                background-color: rgba(250, 204, 20, 0.25) !important;
                border-bottom: 3.5px solid #FFE600 !important;
                cursor: pointer !important;
              }
            `;
            }
          } catch {}

          // 2. 鼠标悬停已划线区域呈现手型图标（实时几何碰撞检测，100% 绝对生效）
          const handleMouseMove = (e: MouseEvent) => {
            if (isMouseDownRef.current) return;

            // 若 target 为高亮元素本身
            const target = e.target as Element | null;
            const tagName = target?.tagName?.toLowerCase();
            if (
              (tagName === 'rect' || tagName === 'line') &&
              target?.closest?.('.reader-highlight, .epubjs-hl, svg.epubjs-hl, [class*="epubjs-hl"]')
            ) {
              contents.document.body.style.cursor = 'pointer';
              return;
            }

            // 几何碰撞检测：检测鼠标是否位于任何高亮 range 的矩形区域内（严格像素级匹配）
            const mouseX = e.clientX;
            const mouseY = e.clientY;
            const allHls = highlightsRef.current || [];
            const inHighlight = allHls.some((hl) => {
              try {
                const range = renditionRef.current?.getRange(hl.cfi_range);
                if (!range) return false;
                const rects = range.getClientRects();
                for (let i = 0; i < rects.length; i++) {
                  const r = rects[i];
                  if (
                    r.width > 0 &&
                    r.height > 0 &&
                    mouseX >= r.left &&
                    mouseX <= r.right &&
                    mouseY >= r.top &&
                    mouseY <= r.bottom
                  ) {
                    return true;
                  }
                }
              } catch {}
              return false;
            });

            if (inHighlight) {
              contents.document.body.style.cursor = 'pointer';
            } else {
              contents.document.body.style.cursor = '';
            }
          };
          contents.document.addEventListener('mousemove', handleMouseMove);

          // 3. 注入 iframe 内部键盘左右翻页监听（严格去重 + 过滤系统连发按键 repeat）
          if (contents.document && !(contents.document as any).__hasKeyHandler) {
            (contents.document as any).__hasKeyHandler = true;

            const handleIframeKeyDown = (e: KeyboardEvent) => {
              if (e.repeat) return; // 拦截操作系统的长按连发
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                e.stopPropagation();
                handlePrevPage();
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                e.stopPropagation();
                handleNextPage();
              }
            };
            contents.document.addEventListener('keydown', handleIframeKeyDown);
          }

          // 鼠标按下时标记正在选择，并隐藏旧浮窗，防止遮挡正在划选的内容
          const handleMouseDown = () => {
            isMouseDownRef.current = true;
            pendingSelectionRef.current = null;
            setSelectionPosition(null);
          };

          // 鼠标松开时，如果有待结算的选区，立即展示浮窗
          const handleMouseUp = () => {
            isMouseDownRef.current = false;
            setTimeout(() => {
              if (pendingSelectionRef.current) {
                showToolbarForSelection(
                  pendingSelectionRef.current.cfiRange,
                  pendingSelectionRef.current.contents
                );
                pendingSelectionRef.current = null;
              }
            }, 30);
          };

          contents.document.addEventListener('mousedown', handleMouseDown);
          contents.document.addEventListener('mouseup', handleMouseUp);
          if (contents.window) {
            contents.window.addEventListener('mousedown', handleMouseDown);
            contents.window.addEventListener('mouseup', handleMouseUp);
          }

          // 点击空白处取消浮层与关闭侧边栏（若点击的是已有划线或笔记区域则唤起对应划线工具栏与笔记卡片）
          contents.document.addEventListener('click', (e: MouseEvent) => {
            if (activePanelRef.current !== null) {
              setActivePanel(null);
            }

            if (isHighlightClickedRef.current) return;

            // 检查点击位置是否精确落入已有高亮矩形（严格几何包围盒判定，绝不使用模糊 caret 容错）
            const mouseX = e.clientX;
            const mouseY = e.clientY;
            const allHls = highlightsRef.current || [];
            const allNotes = notesRef.current || [];

            let clickedHl: HighlightItem | undefined = allHls.find((hl) => {
              try {
                const range = renditionRef.current?.getRange(hl.cfi_range);
                if (!range) return false;
                const rects = range.getClientRects();
                for (let i = 0; i < rects.length; i++) {
                  const r = rects[i];
                  if (
                    r.width > 0 &&
                    r.height > 0 &&
                    mouseX >= r.left &&
                    mouseX <= r.right &&
                    mouseY >= r.top &&
                    mouseY <= r.bottom
                  ) {
                    return true;
                  }
                }
              } catch {}
              return false;
            });

            // 如果在划线列表中未直接命中，检查是否命中附带 Note 的标注区域
            if (!clickedHl) {
              for (const note of allNotes) {
                try {
                  if (!note.cfi) continue;
                  const range = renditionRef.current?.getRange(note.cfi);
                  if (!range) continue;
                  const rects = range.getClientRects();
                  for (let i = 0; i < rects.length; i++) {
                    const r = rects[i];
                    if (
                      r.width > 0 &&
                      r.height > 0 &&
                      mouseX >= r.left &&
                      mouseX <= r.right &&
                      mouseY >= r.top &&
                      mouseY <= r.bottom
                    ) {
                      clickedHl = {
                        id: (note as any).highlight_id || (note as any).highlightId || note.id,
                        cfi_range: note.cfi,
                        text: note.referenced_text,
                        color: 'yellow',
                        chapter: note.chapter || null,
                        percentage: note.percentage || null,
                        created_at: note.created_at,
                      };
                      break;
                    }
                  }
                  if (clickedHl) break;
                } catch {}
              }
            }

            if (clickedHl) {
              openToolbarForHighlight(clickedHl, e);
              return;
            }

            // 点击了真正的空白处，重置高亮选中态
            setActiveHighlightId(null);
            setTimeout(() => {
              if (isHighlightClickedRef.current) return;
              const sel = contents.window?.getSelection();
              if (!sel || sel.isCollapsed || !sel.toString().trim()) {
                setSelectionPosition(null);
              }
            }, 50);
          });
        });

        // 选中文本事件 (若鼠标正在拖拽按住中，则暂存等待 mouseup 结算，防止拖选过程被浮窗遮挡)
        rendition.on('selected', (cfiRange: string, contents: any) => {
          if (!isMounted) return;
          if (isMouseDownRef.current) {
            pendingSelectionRef.current = { cfiRange, contents };
          } else {
            showToolbarForSelection(cfiRange, contents);
          }
        });

        // 划线回显并绑定再次点击事件
        highlights.forEach((hl) => {
          applyDomHighlight(hl);
        });

      } catch (e: any) {
        if (isMounted) {
          setError(e.message || 'Failed to render e-book');
          setLoading(false);
        }
      }
    };

    loadBook();

    // 全局 mouseup 兜底监听，防止拖拽鼠标移出 iframe 释放时丢失 mouseup
    const handleGlobalMouseUp = () => {
      isMouseDownRef.current = false;
    };
    window.addEventListener('mouseup', handleGlobalMouseUp);

    return () => {
      isMounted = false;
      window.removeEventListener('mouseup', handleGlobalMouseUp);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (renditionRef.current) {
        try { renditionRef.current.destroy(); } catch {}
      }
      if (epubBookRef.current) {
        try { epubBookRef.current.destroy(); } catch {}
      }
    };
  }, [bookId, bookData?.id]);

  // 翻页控制 (增加 380ms 严格防抖节流锁，防止连击、双击或键盘连按导致的跳屏丢页)
  const handlePrevPage = useCallback(() => {
    if (isTurningPageRef.current) return;
    isTurningPageRef.current = true;
    setTimeout(() => {
      isTurningPageRef.current = false;
    }, 380);

    setSelectionPosition(null);
    setActiveHighlightId(null);
    renditionRef.current?.prev();
  }, []);

  const handleNextPage = useCallback(() => {
    if (isTurningPageRef.current) return;
    isTurningPageRef.current = true;
    setTimeout(() => {
      isTurningPageRef.current = false;
    }, 380);

    setSelectionPosition(null);
    setActiveHighlightId(null);
    renditionRef.current?.next();
  }, []);

  // 键盘左右键翻页
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // 弹窗开启时不触发键盘翻页
      if (showLookupModal || showAnalysisModal || activePanel) return;
      if (e.repeat) return; // 严格过滤操作系统长按连发
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrevPage();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNextPage();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showLookupModal, showAnalysisModal, activePanel, handlePrevPage, handleNextPage]);

  // 书签状态计算
  useEffect(() => {
    if (!currentCfi || bookmarks.length === 0) {
      setIsCurrentPageBookmarked(false);
      return;
    }
    const hasBm = bookmarks.some(b => b.cfi === currentCfi);
    setIsCurrentPageBookmarked(hasBm);
  }, [currentCfi, bookmarks]);

  // 添加/删除书签
  const handleToggleBookmark = async () => {
    if (!bookId || !currentCfi) return;

    if (isCurrentPageBookmarked) {
      const targetBm = bookmarks.find(b => b.cfi === currentCfi);
      if (targetBm) {
        await safeFetchJson(`/api/books/bookmarks/${targetBm.id}`, { method: 'DELETE' });
        setBookmarks(prev => prev.filter(b => b.id !== targetBm.id));
      }
    } else {
      const newBm = await safeFetchJson<BookmarkItem>(`/api/books/${bookId}/bookmarks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cfi: currentCfi, percentage: currentPercentage }),
      });
      setBookmarks(prev => [...prev, newBm]);
    }
  };

  // 添加划线高亮
  const handleCreateHighlight = async (color: HighlightColor) => {
    if (!bookId || !selectedCfiRange || !selectedText) return;

    try {
      const newHl = await safeFetchJson<HighlightItem>(`/api/books/${bookId}/highlights`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cfiRange: selectedCfiRange,
          text: selectedText,
          color,
          chapter: currentChapter || null,
          percentage: currentPercentage,
        }),
      });

      setHighlights(prev => [...prev, newHl].sort((a, b) => compareCfi(a.cfi_range, b.cfi_range)));
      // 页面即时高亮并绑定点击回调
      applyDomHighlight(newHl);
      setSelectionPosition(null);
    } catch (e) {
      console.error('Failed to create highlight:', e);
    }
  };

  // 修改划线颜色
  const handleUpdateHighlightColor = async (color: HighlightColor) => {
    if (!activeHighlightId) return;
    try {
      await safeFetchJson<HighlightItem>(`/api/books/highlights/${activeHighlightId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ color }),
      });
      setHighlights(prev => prev.map(h => h.id === activeHighlightId ? { ...h, color } : h));

      const targetHl = highlights.find(h => h.id === activeHighlightId);
      if (targetHl) {
        applyDomHighlight({ ...targetHl, color });
      }
      setSelectionPosition(null);
    } catch (e) {
      console.error('Failed to update highlight color:', e);
    }
  };

  // 删除划线
  const handleDeleteHighlight = async (highlightId: string) => {
    try {
      const targetHl = highlights.find(h => h.id === highlightId);
      if (targetHl && renditionRef.current) {
        renditionRef.current.annotations.remove(targetHl.cfi_range, 'underline');
        renditionRef.current.annotations.remove(targetHl.cfi_range, 'highlight');
      }

      await safeFetchJson(`/api/books/highlights/${highlightId}`, { method: 'DELETE' });
      setHighlights(prev => prev.filter(h => h.id !== highlightId));
      setSelectionPosition(null);
    } catch (e) {
      console.error('Failed to delete highlight:', e);
    }
  };

  // 删除书签
  const handleDeleteBookmark = async (bookmarkId: string) => {
    try {
      await safeFetchJson(`/api/books/bookmarks/${bookmarkId}`, { method: 'DELETE' });
      setBookmarks(prev => prev.filter(b => b.id !== bookmarkId));
    } catch (e) {
      console.error('Failed to delete bookmark:', e);
    }
  };

  // 保存笔记想法
  const handleSaveNote = async (content: string) => {
    if (!bookId || !selectedText) return;

    try {
      // 1. 如果尚未存在划线，先自动生成划线
      let hlId = activeHighlightId;
      if (!hlId && selectedCfiRange) {
        const hl = await safeFetchJson<HighlightItem>(`/api/books/${bookId}/highlights`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cfiRange: selectedCfiRange,
            text: selectedText,
            color: 'yellow',
            chapter: currentChapter || null,
            percentage: currentPercentage,
          }),
        });
        setHighlights(prev => [...prev, hl].sort((a, b) => compareCfi(a.cfi_range, b.cfi_range)));
        applyDomHighlight(hl);
        hlId = hl.id;
        setActiveHighlightId(hl.id);
      }

      // 2. 保存 Note 到数据库
      const newNote = await safeFetchJson<NoteItem>(`/api/books/${bookId}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          highlightId: hlId || null,
          cfi: selectedCfiRange || '',
          referencedText: selectedText,
          content,
          chapter: currentChapter || null,
          percentage: currentPercentage,
        }),
      });
      setNotes(prev => [...prev, newNote].sort((a, b) => compareCfi(a.cfi, b.cfi)));
    } catch (e) {
      console.error('Failed to save note:', e);
    }
  };

  // 编辑更新笔记
  const handleUpdateNote = async (noteId: string, content: string) => {
    try {
      const updated = await safeFetchJson<NoteItem>(`/api/books/notes/${noteId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      });
      setNotes(prev => prev.map(n => n.id === noteId ? { ...n, content: updated.content } : n));
    } catch (e) {
      console.error('Failed to update note:', e);
    }
  };

  // 删除笔记
  const handleDeleteNote = async (noteId: string) => {
    try {
      await safeFetchJson(`/api/books/notes/${noteId}`, { method: 'DELETE' });
      setNotes(prev => prev.filter(n => n.id !== noteId));
    } catch (e) {
      console.error('Failed to delete note:', e);
    }
  };

// 将包含逗号的 Range CFI 转换为标准合法的单点起始 CFI（Step CFI）
// 彻底解决 EPUB.js 在分栏多列模式下因 Range CFI 无法解析导致 scrollLeft 滚回 0 的问题
function toSingleCfi(cfi: string): string {
  if (!cfi) return '';
  
  let singleCfi = cfi;

  if (cfi.startsWith('epubcfi(') && cfi.endsWith(')') && cfi.includes(',')) {
    const content = cfi.slice(8, -1);
    const parts = content.split(',');
    if (parts.length >= 2) {
      const base = parts[0];
      const start = parts[1];
      const cleanBase = base.endsWith('/') ? base.slice(0, -1) : base;
      let cleanStart = start;
      if (start.startsWith(':')) {
        cleanStart = start;
      } else {
        cleanStart = start.startsWith('/') ? start : `/${start}`;
      }
      singleCfi = `epubcfi(${cleanBase}${cleanStart})`;
    }
  }

  // Drop terminal text node segment (odd number) if present to avoid EPUB.js resolution failure
  // Example: epubcfi(/6/14!/4/2/76/5:0) -> epubcfi(/6/14!/4/2/76)
  const match = singleCfi.match(/^(epubcfi\(.*)\/(\d+)(:\d+)?\)$/);
  if (match) {
    const nodeNum = parseInt(match[2], 10);
    if (nodeNum % 2 !== 0) {
      singleCfi = `${match[1]})`;
    }
  }

  return singleCfi;
}

  // 统一的划线与笔记高精度分栏跳转定位函数
  const navigateToHighlightOrNote = useCallback(async (hl: HighlightItem, showToolbar: boolean = true) => {
    if (!renditionRef.current || !hl.cfi_range) return;
    setActivePanel(null);
    setSelectionPosition(null);
    setActiveHighlightId(null);
    isTurningPageRef.current = false;

    const rendition = renditionRef.current;
    
    console.log('%c[READER-NAV] ==================== 触发跳转 ====================', 'color: #38bdf8; font-weight: bold; font-size: 14px;');
    console.log('[READER-NAV] 1. 目标文本:', hl.text?.slice(0, 60));
    console.log('[READER-NAV] 2. 原始 CFI:', hl.cfi_range);

    try {
      // Use toSingleCfi to avoid passing Range CFI to display(), 
      // which corrupts epubjs internal location state and breaks annotations.add()
      const targetCfi = toSingleCfi(hl.cfi_range);
      const displayResult = await rendition.display(targetCfi);
      console.log('[READER-NAV] 5. display() 执行完毕, 返回:', displayResult);
      
      // Cross-chapter jump fix: EPUB.js often stops at the beginning of a new chapter
      // if the layout hasn't fully paginated yet. Wait for layout to settle, then enforce again.
      setTimeout(() => {
        if (renditionRef.current) {
          renditionRef.current.display(targetCfi).catch(() => {});
        }
      }, 120);
    } catch (err) {
      console.error('[READER-NAV] display() 执行报错:', err);
    }

    // 2. 等待 DOM 挂载就绪后（包括上面的 120ms 二次 display 防抖），仅在有笔记想法时在目标划线上方弹出微信读书笔记浮窗
    setTimeout(() => {
      applyAllHighlightsAndNotes();
      if (showToolbar) {
        openToolbarForHighlight(hl);
      }
    }, 280);
  }, [applyAllHighlightsAndNotes, openToolbarForHighlight]);

  // 从侧边栏点击划线：跳转（若无附带 Note 想法则不展示操作浮窗）
  const handleNavigateHighlight = useCallback((hl: HighlightItem) => {
    const hasNote = notesRef.current.some(
      n => (n as any).highlight_id === hl.id || (n as any).highlightId === hl.id || n.cfi === hl.cfi_range || (n.referenced_text && n.referenced_text.trim() === hl.text?.trim())
    );
    navigateToHighlightOrNote(hl, hasNote);
  }, [navigateToHighlightOrNote]);

  // 从侧边栏点击笔记：跳转并精准唤起微信读书笔记浮窗
  const handleNavigateNote = useCallback((note: NoteItem) => {
    const matchedHl: HighlightItem = highlightsRef.current.find(
      h => h.id === (note as any).highlight_id || h.id === (note as any).highlightId || h.cfi_range === note.cfi
    ) || {
      id: (note as any).highlight_id || (note as any).highlightId || note.id,
      cfi_range: note.cfi,
      text: note.referenced_text,
      color: 'yellow',
      chapter: note.chapter || null,
      percentage: note.percentage || null,
      created_at: note.created_at,
    };
    navigateToHighlightOrNote(matchedHl, true);
  }, [navigateToHighlightOrNote]);

  // 跳转到指定 CFI 或 Href
  const handleNavigateCfi = (cfi: string) => {
    setSelectionPosition(null);
    setActiveHighlightId(null);
    isTurningPageRef.current = false;
    
    if (renditionRef.current) {
      renditionRef.current.display(cfi).then(() => {
        setTimeout(() => {
          if (renditionRef.current) {
            renditionRef.current.display(cfi).catch(() => {});
          }
        }, 120);
      }).catch(() => {});
    }
  };

  const handleNavigateHref = (href: string) => {
    setSelectionPosition(null);
    setActiveHighlightId(null);
    isTurningPageRef.current = false;
    
    if (renditionRef.current) {
      renditionRef.current.display(href).then(() => {
        setTimeout(() => {
          if (renditionRef.current) {
            renditionRef.current.display(href).catch(() => {});
          }
        }, 120);
      }).catch(() => {});
    }
  };

  return (
    <div className="book-reader-dark">
      {/* 顶部 Header：仿微信读书极简排版 */}
      <header className="reader-top-header">
        <div className="reader-header-left">
          <span className="reader-book-icon">📖</span>
          <h1 className="reader-book-title" title={bookData?.title || 'Loading...'}>
            {getMainTitle(bookData?.title) || 'Loading...'}
          </h1>
        </div>

        <div className="reader-header-right">
          <span className="reader-nav-link" onClick={() => navigate('/reading/books')}>Home</span>
          <span className="reader-nav-divider">|</span>
          <span className="reader-nav-link" onClick={() => navigate('/reading/books/shelf')}>My Shelf</span>
        </div>
      </header>

      {/* 中央主阅读区：仿微信读书舒适宽屏居中卡片 */}
      <div className="reader-main-stage">
        {loading && (
          <div className="reader-loading-cover">
            <span className="spinner" />
            <p>{loadingText}</p>
          </div>
        )}

        {error && (
          <div className="reader-error-cover">
            <span>⚠️</span>
            <p>{error}</p>
            <button className="btn btn-secondary" onClick={() => navigate('/reading/books/shelf')}>
              Back to Shelf
            </button>
          </div>
        )}

        {/* 居中版心卡片容器 */}
        <div className="reader-book-card-container">
          {/* 微信读书风格右上角缎带书签 */}
          <BookmarkZone
            isBookmarked={isCurrentPageBookmarked}
            onToggleBookmark={handleToggleBookmark}
          />

          <div className="reader-viewport" ref={viewerRef} />

          {/* 微信读书风格底部翻页控制按钮与居中矢量进度饼图 */}
          <div className="reader-card-footer-controls">
            <button className="reader-page-btn" onClick={handlePrevPage}>
              ‹ Prev
            </button>
            <ReadingProgressIcon percentage={currentPercentage} />
            <button className="reader-page-btn" onClick={handleNextPage}>
              Next ›
            </button>
          </div>
        </div>

        {/* 右侧悬浮微信读书风格 3 按钮工具栏：Contents、Bookmarks、Notes */}
        <div className="reader-floating-sidebar">
          <button
            className={`floating-tool-btn ${activePanel === 'toc' ? 'active' : ''}`}
            onClick={() => setActivePanel(activePanel === 'toc' ? null : 'toc')}
            title="Table of Contents"
          >
            <span className="tool-btn-icon">📑</span>
            <span className="tool-btn-text">Contents</span>
          </button>

          <button
            className={`floating-tool-btn ${activePanel === 'bookmarks' ? 'active' : ''}`}
            onClick={() => setActivePanel(activePanel === 'bookmarks' ? null : 'bookmarks')}
            title="Bookmarks"
          >
            <span className="tool-btn-icon">🔖</span>
            <span className="tool-btn-text">Bookmarks</span>
          </button>

          <button
            className={`floating-tool-btn ${activePanel === 'notes' ? 'active' : ''}`}
            onClick={() => setActivePanel(activePanel === 'notes' ? null : 'notes')}
            title="Notes & Highlights"
          >
            <span className="tool-btn-icon">📝</span>
            <span className="tool-btn-text">Notes</span>
          </button>
        </div>
      </div>

      {/* 选中文字 / 点击已有划线 浮动工具栏（支持微信读书笔记卡片展示、编辑与删除） */}
      {selectionPosition && (
        <SelectionToolbar
          selectedText={selectedText}
          cfiRange={selectedCfiRange}
          position={selectionPosition}
          highlightId={activeHighlightId}
          activeColor={highlights.find(h => h.id === activeHighlightId)?.color}
          activeNote={currentActiveNote ? {
            id: currentActiveNote.id,
            content: currentActiveNote.content,
            createdAt: currentActiveNote.created_at,
            referencedText: currentActiveNote.referenced_text,
          } : null}
          onClose={() => setSelectionPosition(null)}
          onHighlight={handleCreateHighlight}
          onUpdateHighlightColor={handleUpdateHighlightColor}
          onDeleteHighlight={handleDeleteHighlight}
          onSaveNote={handleSaveNote}
          onUpdateNote={handleUpdateNote}
          onDeleteNote={handleDeleteNote}
          onLookupChunk={() => setShowLookupModal(true)}
          onAnalyzeSentence={() => setShowAnalysisModal(true)}
        />
      )}

      {/* 右侧抽屉面板 (TOC / Bookmarks / Notes) */}
      <NotesSidePanel
        isOpen={activePanel !== null}
        activePanel={activePanel || 'toc'}
        onClose={() => setActivePanel(null)}
        toc={toc}
        highlights={highlights}
        bookmarks={bookmarks}
        notes={notes}
        onNavigateCfi={handleNavigateCfi}
        onNavigateHref={handleNavigateHref}
        onNavigateHighlight={handleNavigateHighlight}
        onNavigateNote={handleNavigateNote}
        onDeleteHighlight={handleDeleteHighlight}
        onDeleteBookmark={handleDeleteBookmark}
        onDeleteNote={handleDeleteNote}
      />

      {/* 语境查词 Lookup 弹窗 */}
      <LookupPanel
        isOpen={showLookupModal}
        selectedText={selectedText}
        sentenceContext={sentenceContext || selectedText}
        bookTitle={getMainTitle(bookData?.title)}
        onClose={() => setShowLookupModal(false)}
      />

      {/* 句子深度意群语法分析弹窗 */}
      <SentenceAnalysisPanel
        isOpen={showAnalysisModal}
        sentenceText={sentenceContext || selectedText}
        bookTitle={getMainTitle(bookData?.title)}
        onClose={() => setShowAnalysisModal(false)}
      />
    </div>
  );
}
