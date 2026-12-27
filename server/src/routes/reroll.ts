import { Router } from 'express';
import { getDb } from '../db/init.js';
import { parseLlmResponse } from '../utils/json.js';
import { buildChatRequestBody, callLlmWithRetry } from '../utils/llm.js';

const router = Router();

router.post('/', async (req, res) => {
  const { word, sentence, previousMeanings } = req.body;

  if (!word || !sentence) {
    return res.status(400).json({ error: 'Both "word" and "sentence" are required.' });
  }

  try {
    const db = getDb();

    // 1. 获取 Reroll 模板
    const promptTemplate = db.prepare("SELECT * FROM prompt_templates WHERE name LIKE '%Reroll%' AND is_active = 1").get() as any;
    if (!promptTemplate) {
      throw new Error('No active Reroll prompt template found.');
    }

    // 2. 拼装 Prompt
    const previousMeaningsText = (previousMeanings || []).map((m: string, i: number) => `[Previous Explanation ${i + 1}]: ${m}`).join('\n');
    const userPrompt = promptTemplate.user_prompt
      .replace('{{word}}', word)
      .replace('{{sentence}}', sentence)
      .replace('{{previousMeanings}}', previousMeaningsText || 'None');

    // 3. 获取激活的模型
    const modelConfig = db.prepare('SELECT * FROM model_configs WHERE is_active = 1').get() as any;
    if (!modelConfig) {
      throw new Error('No active model configured.');
    }

    // 4. 调用模型 (使用高可用自动重试机制)
    const apiUrl = `${modelConfig.base_url.replace(/\/$/, '')}/chat/completions`;
    const requestBody = buildChatRequestBody(modelConfig, {
      messages: [
        { role: 'system', content: promptTemplate.system_prompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.7, // 稍微调高温度增加多样性
      max_tokens: 2048,
    });

    const rawContent = await callLlmWithRetry({
      apiUrl,
      apiKey: modelConfig.api_key,
      requestBody,
    });

    // 5. 解析 JSON 结果，使用 parseLlmResponse 容错解析，并加入 'contextualMeaning' 裸纯文本智能兜底保障
    const result = parseLlmResponse<{ contextualMeaning: string }>(rawContent, 'contextualMeaning');

    res.json(result);
  } catch (err: any) {
    console.error('Reroll error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
