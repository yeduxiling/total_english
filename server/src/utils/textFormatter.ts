import { WORDS_RANKED, WORDS_EXTRA } from '../data/words.js';

// Pre-initialize sets and cost maps
let isInitialized = false;
let validWordsSet: Set<string>;
let wordCosts: Map<string, number>;
const maxWordLen = 20;

function initializeDictionary() {
  if (isInitialized) return;

  const ranked = WORDS_RANKED.split('\n');
  const extra = WORDS_EXTRA.split('\n');
  
  validWordsSet = new Set<string>();
  wordCosts = new Map<string, number>();

  const N = 80000;
  const logN = Math.log(N);

  for (let i = 0; i < ranked.length; i++) {
    const w = ranked[i];
    if (!w) continue;
    validWordsSet.add(w);
    if (i < N) {
      wordCosts.set(w, Math.log((i + 1) * logN));
    }
  }

  const extraCost = Math.log((N + 50000) * logN);
  for (let i = 0; i < extra.length; i++) {
    const w = extra[i];
    if (!w) continue;
    validWordsSet.add(w);
    if (!wordCosts.has(w)) {
      wordCosts.set(w, extraCost);
    }
  }

  // 排除易导致粘连误伤的古代复合虚词/介词（如 thereto, hereto, whereto, thereat, therefor）
  const ARCHAIC_COMPOUND_WORDS = ['thereto', 'hereto', 'whereto', 'thereat', 'therefor', 'hereat', 'whereat'];
  for (const word of ARCHAIC_COMPOUND_WORDS) {
    validWordsSet.delete(word);
    wordCosts.delete(word);
  }

  isInitialized = true;
}

export interface FormatResult {
  original: string;
  formatted: string;
  hasChanges: boolean;
  changeCount: number;
  changes: string[];
}

/**
 * Viterbi dynamic programming compound splitter.
 * Only splits if all pieces are valid English words, with no single-letter garbage (except 'a', 'i').
 */
function viterbiSplit(word: string): string[] | null {
  initializeDictionary();
  const n = word.length;
  if (n < 4) return null;

  const cost = new Float64Array(n + 1);
  const bestK = new Int32Array(n + 1);

  for (let i = 1; i <= n; i++) {
    let minC = Infinity;
    let kVal = 0;
    const startK = Math.max(0, i - maxWordLen);
    for (let k = startK; k < i; k++) {
      const sub = word.slice(k, i);
      const subCost = wordCosts.get(sub);
      const c = cost[k] + (subCost !== undefined ? subCost : 9e9);
      if (c < minC) {
        minC = c;
        kVal = k;
      }
    }
    cost[i] = minC;
    bestK[i] = kVal;
  }

  const pieces: string[] = [];
  let i = n;
  while (i > 0) {
    const k = bestK[i];
    pieces.unshift(word.slice(k, i));
    i = k;
  }

  if (pieces.length <= 1) return null;

  // Validate split pieces:
  // 1. Every piece must be in validWordsSet
  // 2. Length of each piece must be >= 2, unless it's 'a' or 'i'
  for (const piece of pieces) {
    if (!validWordsSet.has(piece)) return null;
    if (piece.length === 1 && piece !== 'a' && piece !== 'i') return null;
  }

  return pieces;
}

/**
 * Format and clean text deterministically without any LLM calls.
 */
export function formatText(input: string): FormatResult {
  if (!input || typeof input !== 'string') {
    return {
      original: input || '',
      formatted: '',
      hasChanges: false,
      changeCount: 0,
      changes: [],
    };
  }

  initializeDictionary();
  const original = input;
  const changes: string[] = [];

  let text = input;

  // 1. Clean invisible characters and normalize special spaces
  const beforeInvisible = text;
  text = text.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '');
  text = text.replace(/[\u00A0\u2002\u2003\u3000]/g, ' ');
  if (text !== beforeInvisible) {
    changes.push('清除不可见字符与规范化异常空格');
  }

  // 2. Line-break hyphenation restoration (e.g. pat-\nterned -> patterned)
  text = text.replace(/([a-zA-Z]+)-\s*[\r\n]+\s*([a-zA-Z]+)/g, (_match, p1, p2) => {
    changes.push(`恢复换行断词: ${p1}-\\n${p2} -> ${p1}${p2}`);
    return `${p1}${p2}`;
  });

  // Same-line hyphen restoration (e.g. pat- terned -> patterned, if word1+word2 is in dictionary)
  text = text.replace(/\b([a-zA-Z]+)-\s+([a-zA-Z]+)\b/g, (match, p1, p2) => {
    const combined = `${p1}${p2}`.toLowerCase();
    if (validWordsSet.has(combined)) {
      changes.push(`恢复断词: ${match} -> ${p1}${p2}`);
      return `${p1}${p2}`;
    }
    return match;
  });

  // 3. Convert soft newlines to spaces
  const beforeNewlines = text;
  text = text.replace(/[\r\n]+/g, ' ');
  if (text !== beforeNewlines && !changes.some(c => c.includes('恢复换行断词'))) {
    changes.push('合并换行为空格');
  }

  // 3.5 Normalize typographic curly apostrophe inside words (e.g. don’t -> don't, hadn’tdone -> hadn'tdone)
  text = text.replace(/([a-zA-Z])[’‘]([a-zA-Z])/g, "$1'$2");

  // 4. Full-width Chinese / CJK punctuation to English ASCII punctuation
  const fullToHalf: Record<string, string> = {
    '，': ', ',
    '。': '. ',
    '！': '! ',
    '？': '? ',
    '：': ': ',
    '；': '; ',
    '（': ' (',
    '）': ') ',
    '【': ' [',
    '】': '] ',
    '“': ' "',
    '”': '" ',
    '‘': " '",
    '’': "' ",
    '—': ' — ',
    '–': ' — ',
    '…': '... ',
  };
  let hasFullPunct = false;
  for (const [full, half] of Object.entries(fullToHalf)) {
    if (text.includes(full)) {
      hasFullPunct = true;
      text = text.replaceAll(full, half);
    }
  }
  if (hasFullPunct) {
    changes.push('规范化全角标点为半角');
  }

  // 5. CamelCase transitions (e.g. forDobby -> for Dobby, GDPRViolations -> GDPR Violations)
  text = text.replace(/([a-z])([A-Z])/g, (_match, p1, p2) => {
    changes.push(`修复大小写粘连: ${p1}${p2} -> ${p1} ${p2}`);
    return `${p1} ${p2}`;
  });
  text = text.replace(/([A-Z]+)([A-Z][a-z])/g, (_match, p1, p2) => {
    changes.push(`修复大小写粘连: ${p1}${p2} -> ${p1} ${p2}`);
    return `${p1} ${p2}`;
  });

  // 5.5 English contraction sticky words (e.g. hadn'tdone -> hadn't done, she'snot -> she's not)
  text = text.replace(/\b([a-zA-Z]+n['’]t)([a-zA-Z]+)\b/gi, (_match, p1, p2) => {
    changes.push(`修复否定缩写粘连: ${p1}${p2} -> ${p1} ${p2}`);
    return `${p1} ${p2}`;
  });
  text = text.replace(/\b([a-zA-Z]+['’](?:s|re|ve|d|ll|m))([a-zA-Z]+)\b/gi, (_match, p1, p2) => {
    changes.push(`修复代词/助动词缩写粘连: ${p1}${p2} -> ${p1} ${p2}`);
    return `${p1} ${p2}`;
  });

  // 5.6 Archaic compound false-positives (e.g. thereto -> there to, hereto -> here to, whereto -> where to, thereat -> there at, therefor -> there for)
  text = text.replace(/\b(there|here|where)(to|at|for)\b/gi, (_match, p1, p2) => {
    changes.push(`拆分古复合词粘连: ${p1}${p2} -> ${p1} ${p2}`);
    return `${p1} ${p2}`;
  });

  // 6. Punctuation spacing
  // Comma, semicolon, colon
  text = text.replace(/([a-zA-Z0-9]),([a-zA-Z])/g, (_match, p1, p2) => {
    changes.push(`修复逗号后缺少空格: ${p1},${p2} -> ${p1}, ${p2}`);
    return `${p1}, ${p2}`;
  });
  text = text.replace(/([a-zA-Z0-9]);([a-zA-Z])/g, (_match, p1, p2) => {
    changes.push(`修复分号后缺少空格: ${p1};${p2} -> ${p1}; ${p2}`);
    return `${p1}; ${p2}`;
  });
  text = text.replace(/(?<!https?)\b([a-zA-Z0-9]+):([a-zA-Z])/g, (_match, p1, p2) => {
    changes.push(`修复冒号后缺少空格: ${p1}:${p2} -> ${p1}: ${p2}`);
    return `${p1}: ${p2}`;
  });
  // Exclamation & question mark
  text = text.replace(/([!?])([a-zA-Z])/g, (_match, p1, p2) => {
    changes.push(`修复标点后缺少空格: ${p1}${p2} -> ${p1} ${p2}`);
    return `${p1} ${p2}`;
  });
  // Dot: end.The -> end. The (avoid numbers 3.14 or abbreviations)
  text = text.replace(/([a-z])\.([A-Z])/g, (_match, p1, p2) => {
    changes.push(`修复句号后缺少空格: ${p1}.${p2} -> ${p1}. ${p2}`);
    return `${p1}. ${p2}`;
  });

  // Quotes and parentheses
  // Paired double quotes: "quoted"word -> "quoted" word, word"quoted" -> word "quoted"
  text = text.replace(/([a-zA-Z0-9])"([^"\n]+)"/g, '$1 "$2"');
  text = text.replace(/"([^"\n]+)"([a-zA-Z0-9])/g, '"$1" $2');
  // Closing double quote right after word/punct followed by word: "hello"she -> "hello" she
  text = text.replace(/([a-zA-Z0-9.!?,'"])"([a-zA-Z0-9])/g, (_match, p1, p2) => {
    changes.push(`修复引号后缺少空格: ${p1}"${p2} -> ${p1}" ${p2}`);
    return `${p1}" ${p2}`;
  });
  // Parentheses: word(detail) -> word (detail), (detail)word -> (detail) word
  text = text.replace(/([a-zA-Z0-9])\(/g, (_match, p1) => {
    changes.push(`修复前括号缺少空格: ${p1}( -> ${p1} (`);
    return `${p1} (`;
  });
  text = text.replace(/\)([a-zA-Z0-9])/g, (_match, p1) => {
    changes.push(`修复后括号缺少空格: )${p1} -> ) ${p1}`);
    return `) ${p1}`;
  });

  // 7. Compound word splitting (e.g. socksthey -> socks they, goldand -> gold and, theybecame -> they became)
  text = text.replace(/\b[a-zA-Z]+\b/g, (tok) => {
    // If capitalized (e.g. Wizardwear, Gladrags, Dobby) or all uppercase, keep intact!
    if (tok[0] === tok[0].toUpperCase() || tok === tok.toUpperCase()) {
      return tok;
    }
    const lower = tok.toLowerCase();
    // If already in dictionary (e.g. including, another, became, into, together, understand), keep intact!
    if (validWordsSet.has(lower)) {
      return tok;
    }
    // Unknown lowercase token: attempt Viterbi compound split
    if (lower.length >= 4) {
      const splitPieces = viterbiSplit(lower);
      if (splitPieces) {
        const replacement = splitPieces.join(' ');
        changes.push(`拆分粘连词: ${tok} -> ${replacement}`);
        return replacement;
      }
    }
    return tok;
  });

  // 8. Normalize multiple spaces and spaces around punctuation
  text = text.replace(/\s+([,.:;?!'")] )/g, '$1');
  text = text.replace(/\(\s+/g, '(');
  text = text.replace(/\s{2,}/g, ' ');
  const formatted = text.trim();

  const hasChanges = formatted !== original.trim();
  const changeCount = hasChanges ? Math.max(changes.length, 1) : 0;

  return {
    original,
    formatted,
    hasChanges,
    changeCount,
    changes,
  };
}
