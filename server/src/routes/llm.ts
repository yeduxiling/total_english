import { Router } from 'express';
import { performLookup } from '../services/lookup.js';
import { formatText } from '../utils/textFormatter.js';

const router = Router();

// POST /api/lookup - 语境查词
router.post('/', async (req, res) => {
  const { word, sentence } = req.body;

  if (!word || !sentence) {
    return res.status(400).json({ error: 'Both "word" and "sentence" are required.' });
  }

  try {
    // 安全兜底格式清洗
    const cleanWord = formatText(word).formatted;
    const cleanSentence = formatText(sentence).formatted;
    const result = await performLookup({ word: cleanWord, sentence: cleanSentence });
    res.json(result);
  } catch (err: any) {
    console.error('Lookup error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
