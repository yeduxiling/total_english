import { WORDS_RANKED, WORDS_EXTRA } from '../data/words.js';

// Pre-initialize sets and cost maps
let isInitialized = false;
let validWordsSet: Set<string>;
let rankedWordsSet: Set<string>;
let wordCosts: Map<string, number>;
const maxWordLen = 20;

const CAPITALIZED_STARTER_WORDS = new Set([
  // Articles / determiners
  'the', 'this', 'that', 'these', 'those', 'some', 'any', 'every', 'each', 'all', 'both',
  'neither', 'either', 'no', 'such', 'my', 'your', 'his', 'her', 'its', 'our', 'their',
  // Pronouns / expletives
  'he', 'she', 'it', 'we', 'you', 'they', 'who', 'whom', 'whose', 'what', 'which',
  'there', 'here', 'one', 'someone', 'somebody', 'something', 'everyone', 'everybody',
  'everything', 'anyone', 'anybody', 'anything', 'nobody', 'nothing',
  // Prepositions
  'in', 'on', 'at', 'to', 'for', 'of', 'by', 'with', 'from', 'into', 'onto', 'upon',
  'about', 'above', 'across', 'after', 'against', 'along', 'among', 'around', 'before',
  'behind', 'below', 'beneath', 'beside', 'between', 'beyond', 'despite', 'during',
  'except', 'inside', 'near', 'off', 'outside', 'over', 'past', 'since', 'through',
  'throughout', 'toward', 'towards', 'under', 'underneath', 'until', 'via', 'within', 'without',
  // Conjunctions / transitions / sentence adverbs
  'and', 'but', 'or', 'nor', 'so', 'yet', 'if', 'unless', 'although', 'though', 'while',
  'whereas', 'when', 'whenever', 'where', 'wherever', 'whether', 'because', 'as', 'once',
  'then', 'now', 'still', 'just', 'only', 'even', 'also', 'never', 'always', 'often',
  'sometimes', 'usually', 'soon', 'suddenly', 'slowly', 'quickly', 'quietly', 'however',
  'therefore', 'meanwhile', 'moreover', 'furthermore', 'nevertheless', 'otherwise',
  'instead', 'indeed', 'perhaps', 'maybe', 'actually', 'finally', 'eventually',
  'unfortunately', 'fortunately',
  // Auxiliaries / modals / wh-adverbs
  'is', 'are', 'was', 'were', 'be', 'been', 'am', 'do', 'does', 'did',
  'have', 'has', 'had', 'can', 'could', 'will', 'would', 'shall', 'should',
  'may', 'might', 'must', 'why', 'how',
]);

const SURNAME_SUFFIX_WORDS = new Set([
  'wood', 'field', 'man', 'men', 'son', 'ton', 'ford', 'worth', 'wick', 'ham',
  'ley', 'burn', 'well', 'hill', 'stone', 'shaw', 'croft', 'land', 'berg', 'stein',
  'holm', 'gard', 'port', 'bridge', 'brook', 'dale', 'mere', 'mont', 'ville', 'burg',
  'ward', 'water', 'side',
]);

const CAPITALIZED_CONTINUATION_WORDS = new Set([
  // Auxiliaries / modals / verbs
  'is', 'are', 'was', 'were', 'am', 'be', 'been', 'being',
  'do', 'does', 'did', 'have', 'has', 'had',
  'will', 'would', 'can', 'could', 'shall', 'should', 'may', 'might', 'must',
  // Function words / pronouns
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'in', 'on', 'at', 'to', 'for', 'of',
  'by', 'with', 'from', 'into', 'onto', 'upon', 'as', 'not', 'no', 'so', 'than',
  'that', 'this', 'these', 'those', 'it', 'its', 'he', 'him', 'his', 'she', 'her',
  'they', 'them', 'their', 'we', 'us', 'our', 'you', 'your', 'who', 'whom', 'whose',
  'which', 'what', 'when', 'where', 'why', 'how', 'then', 'now', 'also', 'too',
  'only', 'just', 'even', 'still', 'already', 'never', 'always', 'often',
  // Common narrative / action verbs (irregular or <5 chars)
  'said', 'asked', 'told', 'replied', 'thought', 'felt', 'knew', 'saw', 'heard',
  'went', 'came', 'got', 'made', 'took', 'gave', 'found', 'left', 'kept', 'held',
  'stood', 'sat', 'ran', 'began', 'seemed', 'looked', 'turned', 'walked', 'tried',
  'started', 'wanted', 'needed', 'opened', 'closed', 'smiled', 'nodded', 'sighed',
  'whispered', 'shouted', 'cried', 'laughed', 'watched', 'stared', 'noticed',
  'realized', 'remembered', 'decided', 'amused',
]);

const NON_VERB_ED_NOUNS = new Set([
  'speed', 'steed', 'breed', 'creed', 'greed', 'bleed', 'shred', 'thread', 'spread',
  'hundred', 'wicked', 'sacred', 'naked', 'beloved', 'ragged', 'rugged', 'dogged',
  'jagged', 'crooked', 'blessed', 'cursed', 'hatred', 'kindred', 'biped',
]);

const NON_VERB_ING_WORDS = new Set([
  'thing', 'nothing', 'anything', 'something', 'everything', 'spring', 'string',
  'morning', 'evening', 'building', 'wedding', 'feeling', 'meaning', 'ceiling',
  'viking', 'sterling', 'darling', 'starling', 'shilling', 'herring', 'pudding',
  'padding', 'bedding', 'funding', 'ending', 'landing', 'standing', 'crossing',
  'blessing', 'dressing', 'spelling', 'selling', 'telling', 'calling', 'falling',
  'killing', 'filling', 'rolling', 'bowling', 'mining', 'dining', 'lining', 'timing',
]);

function initializeDictionary() {
  if (isInitialized) return;

  const ranked = WORDS_RANKED.split('\n');
  const extra = WORDS_EXTRA.split('\n');
  
  validWordsSet = new Set<string>();
  rankedWordsSet = new Set<string>();
  wordCosts = new Map<string, number>();

  const N = 80000;
  const logN = Math.log(N);

  for (let i = 0; i < ranked.length; i++) {
    const w = ranked[i];
    if (!w) continue;
    validWordsSet.add(w);
    if (i < N) {
      rankedWordsSet.add(w);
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

  // 排除易导致粘连误伤的古代复合虚词/介词（如 thereto, hereto, whereto, thereat, therefor）以及语料库常见粘连脏词
  const EXCLUDED_STICKY_WORDS = [
    'thereto', 'hereto', 'whereto', 'thereat', 'therefor', 'hereat', 'whereat',
    'ofthe', 'inthe', 'tothe', 'onthe', 'forthe', 'fromthe', 'bythe', 'andthe',
  ];
  for (const word of EXCLUDED_STICKY_WORDS) {
    validWordsSet.delete(word);
    rankedWordsSet.delete(word);
    wordCosts.delete(word);
  }

  isInitialized = true;
}

/**
 * Decide whether a capitalized unknown word (e.g. Harryamused, Theboy) should be split,
 * while strictly protecting coined/proper nouns (e.g. Gladrags, Wizardwear, Byfield).
 */
function shouldSplitCapitalizedToken(pieces: string[]): boolean {
  if (pieces.length < 2 || pieces.length > 3) return false;
  if (pieces.some(p => !rankedWordsSet.has(p))) return false;

  const [first, second] = pieces;
  const starterMatch =
    CAPITALIZED_STARTER_WORDS.has(first) &&
    (second.length >= 2 || (second === 'a' && first.length >= 3)) &&
    !SURNAME_SUFFIX_WORDS.has(second);

  if (starterMatch) return true;

  if (first.length < 2) return false;

  const isContinuationFunctionOrVerb = CAPITALIZED_CONTINUATION_WORDS.has(second);
  const isInflectedPastVerb =
    second.length >= 5 && second.endsWith('ed') && !NON_VERB_ED_NOUNS.has(second);
  const isInflectedParticiple =
    second.length >= 6 && second.endsWith('ing') && !NON_VERB_ING_WORDS.has(second);

  return isContinuationFunctionOrVerb || isInflectedPastVerb || isInflectedParticiple;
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

  // 1. Clean invisible characters and normalize special spaces / line separators
  const beforeInvisible = text;
  text = text.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD\u034F\u180E]/g, '');
  text = text.replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ');
  text = text.replace(/[\u2028\u2029\u000B\u000C]/g, '\n');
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

  // 7. Compound word splitting (e.g. socksthey -> socks they, goldand -> gold and, theybecame -> they became, Harryamused -> Harry amused)
  text = text.replace(/\b[a-zA-Z]+\b/g, (tok) => {
    // Keep all-uppercase acronyms (e.g. GDPR) intact
    if (tok === tok.toUpperCase()) {
      return tok;
    }
    const lower = tok.toLowerCase();
    // If already in dictionary (or singular form of a ranked plural noun like floorboard/floorboards), keep intact!
    if (
      validWordsSet.has(lower) ||
      (lower.length >= 6 && !lower.endsWith('s') && rankedWordsSet.has(`${lower}s`))
    ) {
      return tok;
    }
    if (lower.length < 4) {
      return tok;
    }

    const isCapitalized = tok[0] === tok[0].toUpperCase();
    const splitPieces = viterbiSplit(lower);
    if (!splitPieces) {
      return tok;
    }

    if (isCapitalized) {
      // Protect coined/proper nouns (e.g. Gladrags, Wizardwear) while splitting clear sticky phrases (e.g. Harryamused, Theboy)
      if (!shouldSplitCapitalizedToken(splitPieces)) {
        return tok;
      }
      const [first, ...rest] = splitPieces;
      const replacement = [first[0].toUpperCase() + first.slice(1), ...rest].join(' ');
      changes.push(`拆分粘连词: ${tok} -> ${replacement}`);
      return replacement;
    }

    const replacement = splitPieces.join(' ');
    changes.push(`拆分粘连词: ${tok} -> ${replacement}`);
    return replacement;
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
