import { getDb } from '../db/init.js';
import { parseLlmResponse } from '../utils/json.js';
import { buildChatRequestBody, callLlmWithRetry } from '../utils/llm.js';
import { compareMeanings } from './meaning-compare.js';

interface LookupRequest {
  word: string;
  sentence: string;
}

interface LookupResult {
  word: string;
  phonetic: string;
  partOfSpeech: string;
  contextualMeaning: string;
  synonyms: string[];
  collocations: string[];
  frequencyRating: number;
  frequencyNote: string;
  matchedMeaningId: string | null;
}

interface ExistingMeaning {
  id: string;
  contextual_meaning: string;
}

/**
 * Normalizes sentence for comparison (normalizes whitespace and removes wrapping quotes)
 */
function normalizeSentence(text: string): string {
  return text
    .trim()
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '');
}

/**
 * Returns possible stems/inflection bases for common English words
 */
function getPossibleStems(w: string): string[] {
  const s = w.toLowerCase().trim();
  const stems = new Set<string>([s]);

  // Handle multi-word chunks by stemming individual tokens as well
  if (s.includes(' ')) {
    const parts = s.split(/\s+/);
    const stemmedFirst = getPossibleStems(parts[0]);
    for (const sf of stemmedFirst) {
      stems.add([sf, ...parts.slice(1)].join(' '));
    }
    return Array.from(stems);
  }

  // -ed past tense
  if (s.endsWith('ied') && s.length > 4) stems.add(s.slice(0, -3) + 'y');
  if (s.endsWith('ed')) {
    stems.add(s.slice(0, -2)); // affronted -> affront, looked -> look
    stems.add(s.slice(0, -1)); // loved -> love, cared -> care
    // doubled consonant: stopped -> stop, planned -> plan, begged -> beg
    if (s.length > 4 && s[s.length - 3] === s[s.length - 4]) {
      stems.add(s.slice(0, -3));
    }
  }

  // -ing gerund / participle
  if (s.endsWith('ing')) {
    stems.add(s.slice(0, -3)); // looking -> look
    stems.add(s.slice(0, -3) + 'e'); // taking -> take
    if (s.length > 5 && s[s.length - 4] === s[s.length - 5]) {
      stems.add(s.slice(0, -4)); // running -> run
    }
  }

  // -es, -s plural / 3rd person
  if (s.endsWith('ies') && s.length > 4) stems.add(s.slice(0, -3) + 'y'); // parties -> party
  if (s.endsWith('es')) {
    stems.add(s.slice(0, -2)); // boxes -> box
    stems.add(s.slice(0, -1)); // cakes -> cake
  } else if (s.endsWith('s') && s.length > 3) {
    stems.add(s.slice(0, -1)); // cats -> cat
  }

  // -er, -est
  if (s.endsWith('est') && s.length > 4) {
    stems.add(s.slice(0, -3));
    stems.add(s.slice(0, -2)); // largest -> large
  } else if (s.endsWith('er') && s.length > 3) {
    stems.add(s.slice(0, -2));
    stems.add(s.slice(0, -1)); // larger -> large
  }

  // -ly
  if (s.endsWith('ly') && s.length > 4) {
    stems.add(s.slice(0, -2));
  }

  return Array.from(stems);
}

function isSameChunk(queriedWord: string, dbWord: string, variants: string[]): boolean {
  const qLower = queriedWord.trim().toLowerCase();
  const dbLower = dbWord.trim().toLowerCase();

  // 1. Exact case-insensitive match
  if (qLower === dbLower) return true;

  // 2. Exact match against saved meaning variants
  if (variants.some(v => v.trim().toLowerCase() === qLower)) return true;

  // 3. Stems intersection (handles affronted ↔ affront, turned up ↔ turn up, etc.)
  const qStems = getPossibleStems(qLower);
  const dbStems = getPossibleStems(dbLower);
  for (const qs of qStems) {
    if (dbStems.includes(qs)) return true;
  }

  // 4. One contains the other as a whole word boundary
  const regexWord = (target: string, pattern: string) =>
    new RegExp(`\\b${pattern.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')}\\b`, 'i').test(target);

  if (regexWord(qLower, dbLower) || regexWord(dbLower, qLower)) {
    return true;
  }

  return false;
}

function findExistingChunkExample(db: any, word: string, sentence: string) {
  const cleanWord = word.trim();
  const cleanSentence = sentence.trim();
  const normSentence = normalizeSentence(cleanSentence);

  // Search examples where the sentence matches
  const candidateExamples = db.prepare(`
    SELECT e.id as example_id, e.meaning_id, e.sentence, e.source, e.added_at,
           m.word_id, m.contextual_meaning, m.synonyms, m.collocations, m.frequency_rating, m.frequency_note,
           w.word, w.phonetic, w.part_of_speech
    FROM examples e
    JOIN meanings m ON e.meaning_id = m.id
    JOIN words w ON m.word_id = w.id
    WHERE TRIM(e.sentence) = ?
  `).all(cleanSentence) as any[];

  // If no exact trim match, check normalized whitespace
  let matchedRows = candidateExamples;
  if (matchedRows.length === 0) {
    const allExamples = db.prepare(`
      SELECT e.id as example_id, e.meaning_id, e.sentence, e.source, e.added_at,
             m.word_id, m.contextual_meaning, m.synonyms, m.collocations, m.frequency_rating, m.frequency_note,
             w.word, w.phonetic, w.part_of_speech
      FROM examples e
      JOIN meanings m ON e.meaning_id = m.id
      JOIN words w ON m.word_id = w.id
    `).all() as any[];

    matchedRows = allExamples.filter(row => normalizeSentence(row.sentence).toLowerCase() === normSentence.toLowerCase());
  }

  if (matchedRows.length === 0) {
    return null;
  }

  // Verify if it corresponds to the same chunk
  for (const row of matchedRows) {
    const variants = (db.prepare(
      'SELECT word FROM meaning_variants WHERE meaning_id = ?'
    ).all(row.meaning_id) as any[]).map(v => v.word || '');

    if (isSameChunk(cleanWord, row.word, variants)) {
      const allExamples = db.prepare(
        'SELECT id, sentence, source, added_at FROM examples WHERE meaning_id = ? ORDER BY added_at'
      ).all(row.meaning_id) as any[];

      const allVariants = (db.prepare(
        'SELECT contextual_meaning FROM meaning_variants WHERE meaning_id = ? ORDER BY is_selected DESC, created_at ASC'
      ).all(row.meaning_id) as any[]).map(v => v.contextual_meaning);

      let synonyms: string[] = [];
      let collocations: string[] = [];
      try {
        if (row.synonyms) synonyms = JSON.parse(row.synonyms);
      } catch {}
      try {
        if (row.collocations) collocations = JSON.parse(row.collocations);
      } catch {}

      const result: LookupResult = {
        word: row.word,
        phonetic: row.phonetic || '',
        partOfSpeech: row.part_of_speech || '',
        contextualMeaning: row.contextual_meaning,
        synonyms,
        collocations,
        frequencyRating: row.frequency_rating || 0,
        frequencyNote: row.frequency_note || '',
        matchedMeaningId: row.meaning_id,
      };

      const existingChunk = {
        meaning_id: row.meaning_id,
        word_id: row.word_id,
        word: row.word,
        phonetic: row.phonetic || '',
        part_of_speech: row.part_of_speech || '',
        contextual_meaning: row.contextual_meaning,
        synonyms,
        collocations,
        example_count: allExamples.length,
        examples: allExamples,
      };

      return {
        result,
        isExistingWord: true,
        existingWordId: row.word_id,
        rawResponse: 'Retrieved from existing dictionary entry (duplicate sentence detected, skipped LLM call).',
        isExistingExample: true,
        existingChunk,
        variants: allVariants.length > 0 ? allVariants : [row.contextual_meaning],
        source: row.source || undefined,
      };
    }
  }

  return null;
}

/**
 * 查词核心逻辑：
 * 0. 检查同一个 chunk 的例句在词典中是否已存在（如存在则直接返回已有解释，完全免调用大模型）
 * 1. 查词典是否已有该词
 * 2. 选择对应的 prompt 模板
 * 3. 拼装 prompt
 * 4. 调用大模型
 * 5. 解析返回结果
 */
export async function performLookup(req: LookupRequest): Promise<{
  result: LookupResult;
  isExistingWord: boolean;
  existingWordId: number | null;
  rawResponse: string;
  isExistingExample?: boolean;
  existingChunk?: any;
  variants?: string[];
  source?: string;
}> {
  const db = getDb();
  const { word, sentence } = req;
  const cleanWord = word.trim();
  const cleanSentence = sentence.trim();

  // 0. 查重优先拦截：如果同一个 chunk 的例句在词典中已存在，直接返回已有释义，完全跳过大模型调用
  const existingExampleResult = findExistingChunkExample(db, cleanWord, cleanSentence);
  if (existingExampleResult) {
    db.prepare('INSERT INTO query_history (word, sentence, result_json) VALUES (?, ?, ?)')
      .run(word, sentence, JSON.stringify(existingExampleResult.result));
    return existingExampleResult;
  }

  // 1. 查词典
  const existingWord = db.prepare('SELECT * FROM words WHERE word = ? COLLATE NOCASE').get(word) as any;
  let existingMeanings: ExistingMeaning[] = [];
  let isExistingWord = false;
  let existingWordId: number | null = null;

  if (existingWord) {
    isExistingWord = true;
    existingWordId = existingWord.id;
    existingMeanings = db.prepare('SELECT id, contextual_meaning FROM meanings WHERE word_id = ?').all(existingWord.id) as ExistingMeaning[];
  }

  // 2. 选择 prompt 模板
  let promptTemplate: any;
  if (isExistingWord && existingMeanings.length > 0) {
    promptTemplate = db.prepare("SELECT * FROM prompt_templates WHERE name LIKE '%已有词%' AND is_active = 1").get();
  }
  if (!promptTemplate) {
    promptTemplate = db.prepare("SELECT * FROM prompt_templates WHERE name LIKE '%新词%' AND is_active = 1").get();
  }
  if (!promptTemplate) {
    // Fallback: 获取任何一个激活的模板
    promptTemplate = db.prepare("SELECT * FROM prompt_templates WHERE is_active = 1 LIMIT 1").get();
  }
  if (!promptTemplate) {
    throw new Error('No active prompt template found. Please check Settings.');
  }

  // 3. 拼装 prompt
  let userPrompt = promptTemplate.user_prompt
    .replace('{{word}}', word)
    .replace('{{sentence}}', sentence);

  // 如果是已有词，注入含义列表
  if (isExistingWord && existingMeanings.length > 0) {
    const meaningsText = existingMeanings
      .map((m, i) => `[Meaning ${i + 1}] ID: ${m.id} | Meaning: ${m.contextual_meaning}`)
      .join('\n');
    userPrompt = userPrompt.replace('{{existingMeanings}}', meaningsText);
  }

  // 4. 获取激活的模型配置
  const modelConfig = db.prepare('SELECT * FROM model_configs WHERE is_active = 1').get() as any;
  if (!modelConfig) {
    throw new Error('No active model configured. Please go to Settings to add one.');
  }

  // 5. 调用大模型 (使用高可用自动重试机制)
  const apiUrl = `${modelConfig.base_url.replace(/\/$/, '')}/chat/completions`;
  const requestBody = buildChatRequestBody(modelConfig, {
    messages: [
      { role: 'system', content: promptTemplate.system_prompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.3,
    max_tokens: 4096,
  });

  const rawContent = await callLlmWithRetry({
    apiUrl,
    apiKey: modelConfig.api_key,
    requestBody,
  });

  // 6. 解析 JSON 结果
  const result = parseLlmResponse<LookupResult>(rawContent);

  // 清洗大模型返回的单词原型，如不存在则使用原始输入词
  let baseWord = result.word ? result.word.trim() : word.trim();

  // 如果首字母是大写且不是全大写缩写，将首字母转为小写
  if (baseWord && !/^[A-Z]{2,}/.test(baseWord)) {
    baseWord = baseWord.charAt(0).toLowerCase() + baseWord.slice(1);
  }
  result.word = baseWord;

  // 【第二阶段自愈查重】：如果先前输入词没匹配上已有词，但大模型提取出的原型在库中确实存在，
  // 我们将这次查询修正为对该已有原型词条的“追加释义”操作，保障数据库中单词唯一性。
  if (!isExistingWord) {
    const existingWordByBase = db.prepare('SELECT * FROM words WHERE word = ? COLLATE NOCASE').get(baseWord) as any;
    if (existingWordByBase) {
      isExistingWord = true;
      existingWordId = existingWordByBase.id;
      existingMeanings = db.prepare('SELECT id, contextual_meaning FROM meanings WHERE word_id = ?').all(existingWordByBase.id) as ExistingMeaning[];
      // 保持 matchedMeaningId 为 null，表示在此原型词条下追加新含义
      result.matchedMeaningId = null;
    }
  }

  // 【第三阶段语义比较】：如果是已有词但大模型判定为新含义，
  // 使用专门的语义比较服务再次确认是否真的是不同含义
  if (isExistingWord && !result.matchedMeaningId && existingMeanings.length > 0) {
    const matchedId = await compareMeanings(result.word, result.contextualMeaning, existingMeanings);
    if (matchedId) {
      result.matchedMeaningId = matchedId;
    }
  }

  // 7. 保存查询历史
  db.prepare('INSERT INTO query_history (word, sentence, result_json) VALUES (?, ?, ?)')
    .run(word, sentence, JSON.stringify(result));

  return {
    result,
    isExistingWord,
    existingWordId,
    rawResponse: rawContent,
  };
}
