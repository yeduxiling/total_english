import { Router } from 'express';
import { formatText } from '../utils/textFormatter.js';

const router = Router();

// POST /api/utils/format-text - 确定性文本格式整理
router.post('/format-text', (req, res) => {
  const { text } = req.body;

  if (typeof text !== 'string') {
    return res.status(400).json({ error: 'Field "text" must be a string.' });
  }

  try {
    const result = formatText(text);
    return res.json(result);
  } catch (err: any) {
    console.error('Format text error:', err);
    return res.status(500).json({ error: err.message || 'Formatting failed' });
  }
});

export default router;
