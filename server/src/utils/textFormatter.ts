import { WORDS_RANKED, WORDS_EXTRA } from '../data/words.js';

// Pre-initialize sets and cost maps
let isInitialized = false;
let validWordsSet: Set<string>;
let rankedWordsSet: Set<string>;
let wordRankMap: Map<string, number>;
let wordCosts: Map<string, number>;
const maxWordLen = 20;

// Real lowercase 2-letter English words allowed as standalone pieces when splitting sticky words.
// All other 2-letter tokens in web corpora (e.g. "ed", "er", "es", "st", "sp", "ly", state/country codes)
// must NEVER be produced as standalone words by Viterbi compound splitting.
const VALID_TWO_LETTER_SPLIT_WORDS = new Set([
  'am', 'an', 'as', 'at', 'be', 'by', 'do', 'go', 'he', 'hi',
  'if', 'in', 'is', 'it', 'me', 'my', 'no', 'of', 'oh', 'ok',
  'on', 'or', 'so', 'to', 'up', 'us', 'we',
]);

// Bound morphemes, inflection fragments, and common web/tech abbreviations that exist in raw web
// frequency corpora but must NEVER be produced as standalone words when splitting sticky tokens.
const BLOCKED_SPLIT_PIECES = new Set([
  // Bound morphological suffixes & inflection fragments
  'ing', 'ings', 'est', 'tion', 'sion', 'ment', 'ness', 'ful', 'ous', 'ive',
  'ize', 'ise', 'ish', 'ist', 'ism', 'ity', 'ary', 'ory', 'ier', 'ies', 'ied',
  'ers', 'ded', 'ted', 'ked', 'xed', 'ned', 'ped', 'med', 'ged', 'ble', 'ent',
  'ant', 'ence', 'ance', 'ily', 'ally',
  // Bound prefixes
  'pre', 'sub', 'non', 'dis', 'mis', 'anti', 'semi', 'multi', 'micro', 'mini',
  'inter', 'trans', 'ultra', 'mega', 'meta', 'proto', 'pseudo', 'quasi',
  // Non-word web/tech abbreviations & junk fragments
  'str', 'als', 'aur', 'ors', 'hor', 'ppa', 'disa', 'wai', 'dest', 'madd',
  'bello', 'fro', 'src', 'ref', 'def', 'var', 'const', 'php', 'html', 'http',
  'www', 'pdf', 'xml', 'css', 'sql', 'api', 'url', 'usb', 'dvd', 'lcd', 'gps',
  'cpu', 'ftp', 'etc', 'mrs', 'jan', 'feb', 'apr', 'jun', 'jul', 'aug', 'sep',
  'oct', 'nov', 'dec', 'mon', 'tue', 'thu', 'fri', 'pst', 'edt', 'gmt', 'utc',
  'usd', 'eur', 'mhz', 'mph', 'lbs', 'qty', 'avg', 'misc', 'dept', 'govt',
  'intl', 'univ', 'assoc', 'prof', 'capt', 'sgt', 'cpl', 'maj', 'vol', 'fig',
  'sec', 'para', 'eds', 'info', 'admin', 'config', 'prev', 'tmp', 'temp',
  'orig', 'init', 'exec', 'eval', 'impl', 'docs', 'libs', 'obj', 'pkg', 'dev',
  'err', 'msg', 'req', 'res', 'resp', 'ctx', 'env', 'cfg', 'opts', 'vals',
  'nums', 'idx', 'ptr', 'buf', 'mem', 'imag', 'pers',
]);

// Common modern base/irregular words missing from the static dictionary tables
const EXTRA_KNOWN_WORDS = [
  'overreact', 'overate', 'overslept', 'underfund', 'outgrew', 'outran', 'outshone',
  'onboard', 'floorboard',
];

// Closed-class words and non-verb tokens that do not take regular inflections (-ed/-ing/-er/-est/-s),
// preventing sticky pairs like "thered" (the + red) or "wered" (we + red) from matching "there + d" / "were + d".
const NON_INFLECTABLE_STEMS = new Set([
  'the', 'this', 'that', 'these', 'those', 'some', 'any', 'every', 'each', 'all', 'both',
  'neither', 'either', 'such', 'your', 'his', 'her', 'its', 'our', 'their', 'ours', 'hers', 'mine',
  'she', 'they', 'them', 'who', 'whom', 'whose', 'what', 'which', 'there', 'here', 'where',
  'were', 'youre', 'theyre', 'dont', 'doesnt', 'didnt', 'wont', 'cant', 'isnt', 'arent', 'wasnt', 'werent',
  'from', 'into', 'onto', 'upon', 'about', 'above', 'across', 'after', 'against', 'along',
  'among', 'around', 'before', 'behind', 'below', 'beneath', 'beside', 'between', 'beyond',
  'despite', 'during', 'except', 'inside', 'outside', 'through', 'throughout', 'toward',
  'towards', 'under', 'underneath', 'until', 'via', 'within', 'without',
  'and', 'but', 'nor', 'yet', 'unless', 'although', 'though', 'whereas', 'when', 'whenever',
  'wherever', 'whether', 'because', 'since', 'once', 'else', 'then', 'than', 'now', 'still',
  'just', 'only', 'even', 'also', 'never', 'always', 'often', 'ever', 'again', 'already',
  'more', 'most', 'none', 'same', 'much', 'many', 'very', 'almost', 'quite', 'rather', 'enough',
  'however', 'therefore', 'meanwhile', 'moreover', 'furthermore', 'nevertheless', 'otherwise',
  'instead', 'indeed', 'perhaps', 'maybe', 'why', 'how', 'not', 'for', 'with',
  'are', 'was', 'been', 'does', 'did', 'has', 'had', 'have', 'can', 'could', 'will', 'would',
  'shall', 'should', 'may', 'might', 'must', 'cannot',
  'andre',
]);

// Core closed-class starters used to detect when a low-frequency 3-4 letter typo/obscure stem
// (e.g. "ther", "ofr", "theb") would otherwise mask a clear sticky pair like "the red" or "the bed".
const CORE_STICKY_STARTERS = new Set([
  'the', 'of', 'in', 'on', 'at', 'by', 'to', 'for', 'and', 'or', 'he', 'she', 'we', 'it',
]);

const BOUND_WORD_PREFIXES = [
  'un', 're', 'dis', 'mis', 'non', 'pre', 'sub', 'anti', 'semi',
  'inter', 'trans', 'multi', 'micro', 'mini',
];

const CONSONANT_RE = /^[bcdfghjklmnpqrstvwxz]$/;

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
  wordRankMap = new Map<string, number>();
  wordCosts = new Map<string, number>();

  const N = 80000;
  const logN = Math.log(N);

  for (let i = 0; i < ranked.length; i++) {
    const w = ranked[i];
    if (!w) continue;
    validWordsSet.add(w);
    wordRankMap.set(w, i);
    if (i < N) {
      rankedWordsSet.add(w);
      // Only allow genuine English words as standalone Viterbi split pieces:
      // - 1-letter: only 'a' (pronoun 'I' is uppercase and handled separately)
      // - 2-letter: only real 2-letter English words (excludes 'ed', 'er', 'es', 'st', 'sp', etc.)
      // - 3-letter: only top-15k ranked words not in BLOCKED_SPLIT_PIECES (excludes 'ing', 'est', 'ted', 'ded', web abbrs)
      // - 4+ letter: ranked words not in BLOCKED_SPLIT_PIECES
      const allowedForSplit =
        (w.length === 1 && w === 'a') ||
        (w.length === 2 && VALID_TWO_LETTER_SPLIT_WORDS.has(w)) ||
        (w.length === 3 && i < 15000 && !BLOCKED_SPLIT_PIECES.has(w)) ||
        (w.length >= 4 && !BLOCKED_SPLIT_PIECES.has(w));
      if (allowedForSplit) {
        wordCosts.set(w, Math.log((i + 1) * logN));
      }
    }
  }

  // Keep WORDS_EXTRA strictly for word preservation & morphological stem lookup (never as Viterbi split pieces,
  // preventing obscure 1934 headwords like "snee" or "ked" from shredding words into "snee red" / "mimic ked").
  for (let i = 0; i < extra.length; i++) {
    const w = extra[i];
    if (!w) continue;
    validWordsSet.add(w);
  }

  for (const w of EXTRA_KNOWN_WORDS) {
    validWordsSet.add(w);
  }

  // 排除易导致粘连误伤的古代复合虚词/介词（如 thereto, hereto, whereto, thereat, therefor）以及语料库常见粘连脏词
  const EXCLUDED_STICKY_WORDS = [
    'thereto', 'hereto', 'whereto', 'thereat', 'therefor', 'hereat', 'whereat',
    'ofthe', 'inthe', 'tothe', 'onthe', 'forthe', 'fromthe', 'bythe', 'andthe',
  ];
  for (const word of EXCLUDED_STICKY_WORDS) {
    validWordsSet.delete(word);
    rankedWordsSet.delete(word);
    wordRankMap.delete(word);
    wordCosts.delete(word);
  }

  isInitialized = true;
}

/**
 * Returns true if `word` splits cleanly into a core closed-class starter + a high-frequency word
 * (e.g. "the red", "the bed", "in bed", "she was"), so an obscure/low-frequency stem doesn't mask it.
 */
function hasClearCoreStickySplit(lower: string): boolean {
  const pieces = viterbiSplit(lower);
  if (!pieces || pieces.length !== 2) return false;
  const [first, second] = pieces;
  if (!CORE_STICKY_STARTERS.has(first)) return false;
  const secondRank = wordRankMap.get(second);
  return secondRank !== undefined && secondRank < 2000;
}

function isAnyValidStem(stem: string, minLen = 3): boolean {
  return stem.length >= minLen && !NON_INFLECTABLE_STEMS.has(stem) && validWordsSet.has(stem);
}

function isValidInflectionStem(stem: string, fullWord: string, minLen = 3): boolean {
  if (!isAnyValidStem(stem, minLen)) return false;

  // For short (3-4 letter) low-frequency/extra stems (e.g. web typos "ther", "ofr", "theb", "inbe"),
  // yield to an unmistakable core sticky pair like "the red", "of red", "the bed", "in bed",
  // while preserving real inflected verbs like "howled" (howl), "leered" (leer), "furled" (furl).
  if (stem.length <= 4) {
    const rank = wordRankMap.get(stem);
    if (rank === undefined || rank >= 15000) {
      if (hasClearCoreStickySplit(fullWord)) return false;
    }
  }
  return true;
}

/**
 * Recognizes regular English inflected and derived forms (-ed, -ing, -er, -est, -s/-es/-ies/-ves,
 * -ly/-ily/-ally, -ness/-iness) whose base lemmas exist in the dictionary, so valid words like
 * "panted", "gulped", "sneered", "marvelled", "clenching", "fattest", "scurried", "mimicked"
 * are never split.
 */
function isRegularInflection(lower: string, depth = 0): boolean {
  const len = lower.length;
  if (len < 4 || depth > 2) return false;

  // 1. Past tense / past participle: -ed, -d, doubled-consonant + ed, -ied, -cked
  if (lower.endsWith('ed') && len >= 5) {
    // stem + ed (e.g. panted -> pant, gulped -> gulp, sneered -> sneer, howled -> howl, hexed -> hex)
    if (isValidInflectionStem(lower.slice(0, -2), lower, 3)) return true;
    // silent -e + d (e.g. winced -> wince, tiptoed -> tiptoe, foraged -> forage, berated -> berate)
    if (isValidInflectionStem(lower.slice(0, -1), lower, 4)) return true;
    // doubled final consonant + ed (e.g. prodded -> prod, jotted -> jot, marvelled -> marvel)
    if (len >= 6 && lower[len - 3] === lower[len - 4] && CONSONANT_RE.test(lower[len - 3])) {
      if (isAnyValidStem(lower.slice(0, -3), 3)) return true;
    }
    // -ied -> -y (e.g. scurried -> scurry, tidied -> tidy)
    if (lower.endsWith('ied') && len >= 5) {
      if (isAnyValidStem(lower.slice(0, -3) + 'y', 3)) return true;
    }
    // -cked -> -c (e.g. mimicked -> mimic, frolicked -> frolic, picnicked -> picnic)
    if (lower.endsWith('cked') && len >= 6) {
      if (isAnyValidStem(lower.slice(0, -3), 3)) return true;
    }
  }

  // 2. Present participle / gerund: -ing, drop-e + ing, doubled-consonant + ing, -ying -> -ie, -cking -> -c
  if (lower.endsWith('ing') && len >= 6) {
    if (isValidInflectionStem(lower.slice(0, -3), lower, 3)) return true;
    if (isValidInflectionStem(lower.slice(0, -3) + 'e', lower, 4)) return true;
    if (len >= 7 && lower[len - 4] === lower[len - 5] && CONSONANT_RE.test(lower[len - 4])) {
      if (isAnyValidStem(lower.slice(0, -4), 3)) return true;
    }
    if (lower.endsWith('ying') && len >= 6) {
      if (isAnyValidStem(lower.slice(0, -4) + 'ie', 3)) return true;
    }
    if (lower.endsWith('cking') && len >= 7) {
      if (isAnyValidStem(lower.slice(0, -4), 3)) return true;
    }
  }

  // 3. Superlative -est / comparative -er
  if (lower.endsWith('est') && len >= 6) {
    if (len >= 7 && lower[len - 4] === lower[len - 5] && CONSONANT_RE.test(lower[len - 4])) {
      if (isAnyValidStem(lower.slice(0, -4), 3)) return true;
    }
    if (lower.endsWith('iest') && len >= 7) {
      if (isAnyValidStem(lower.slice(0, -4) + 'y', 4)) return true;
    }
    if (isValidInflectionStem(lower.slice(0, -3), lower, 4)) return true;
    if (isValidInflectionStem(lower.slice(0, -2), lower, 4)) return true;
  }

  if (lower.endsWith('er') && len >= 5) {
    if (len >= 6 && lower[len - 3] === lower[len - 4] && CONSONANT_RE.test(lower[len - 3])) {
      if (isAnyValidStem(lower.slice(0, -3), 3)) return true;
    }
    if (lower.endsWith('ier') && len >= 6) {
      if (isAnyValidStem(lower.slice(0, -3) + 'y', 4)) return true;
    }
    if (isValidInflectionStem(lower.slice(0, -2), lower, 4)) return true;
    if (isValidInflectionStem(lower.slice(0, -1), lower, 4)) return true;
  }

  // 4. Plural / 3rd-person singular: -ies, -ves, -es, -s
  if (lower.endsWith('ies') && len >= 5) {
    if (isAnyValidStem(lower.slice(0, -3) + 'y', 3)) return true;
  }
  if (lower.endsWith('ves') && len >= 6) {
    if (isAnyValidStem(lower.slice(0, -3) + 'f', 4) || isAnyValidStem(lower.slice(0, -3) + 'fe', 4)) return true;
  }
  if (lower.endsWith('es') && len >= 5) {
    const stem = lower.slice(0, -2);
    if (/(s|sh|ch|x|z|o)$/.test(stem) && isValidInflectionStem(stem, lower, 3)) return true;
  }
  if (lower.endsWith('s') && !lower.endsWith('ss') && len >= 5) {
    const stem = lower.slice(0, -1);
    if (isValidInflectionStem(stem, lower, 4)) {
      if (rankedWordsSet.has(stem) || !hasClearCoreStickySplit(lower)) return true;
    }
  }

  // 5. Adverbs (-ly, -ily, -ally) & nouns (-ness, -iness)
  if (lower.endsWith('ily') && len >= 6) {
    if (isAnyValidStem(lower.slice(0, -3) + 'y', 4)) return true;
  }
  if (lower.endsWith('ally') && len >= 7) {
    if (isAnyValidStem(lower.slice(0, -4), 3)) return true;
  }
  if (lower.endsWith('ly') && len >= 6) {
    const stem = lower.slice(0, -2);
    if (isValidInflectionStem(stem, lower, 4) || isRegularInflection(stem, depth + 1)) return true;
  }
  if (lower.endsWith('iness') && len >= 8) {
    if (isAnyValidStem(lower.slice(0, -5) + 'y', 4)) return true;
  }
  if (lower.endsWith('ness') && len >= 7) {
    const stem = lower.slice(0, -4);
    if (isValidInflectionStem(stem, lower, 3) || isRegularInflection(stem, depth + 1)) return true;
  }

  return false;
}

/**
 * Checks whether a lowercase token is already a valid English word (dictionary entry,
 * singular of a ranked plural, regular inflection, or bound-prefixed form).
 */
function isKnownEnglishWord(lower: string): boolean {
  if (validWordsSet.has(lower)) return true;
  if (lower.length >= 6 && !lower.endsWith('s') && rankedWordsSet.has(`${lower}s`)) return true;
  if (isRegularInflection(lower)) return true;

  for (const prefix of BOUND_WORD_PREFIXES) {
    if (lower.startsWith(prefix) && lower.length >= prefix.length + 4) {
      const rest = lower.slice(prefix.length);
      if (validWordsSet.has(rest) || isRegularInflection(rest)) {
        return true;
      }
    }
  }
  return false;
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
 * Only splits if all pieces are allowed standalone English words in wordCosts.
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

  if (cost[n] >= 9e9) return null;

  const pieces: string[] = [];
  let i = n;
  while (i > 0) {
    const k = bestK[i];
    pieces.unshift(word.slice(k, i));
    i = k;
  }

  if (pieces.length <= 1) return null;

  // Validate split pieces: every piece must be in the curated split vocabulary (wordCosts)
  for (const piece of pieces) {
    if (!wordCosts.has(piece)) return null;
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
  text = text.replace(/[\p{Cf}\u034F\u180E\uFFFC]/gu, '');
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
    // If already a known English word (dictionary entry, regular inflection like panted/gulped/marvelled,
    // singular of a ranked plural like floorboard/floorboards, or bound-prefixed form), keep intact!
    if (isKnownEnglishWord(lower)) {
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
