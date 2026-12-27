import { Router } from 'express';
import { getDb } from '../db/init.js';
import { v4 as uuidv4 } from 'uuid';
import {
  buildChatRequestBody,
  extractApiErrorMessage,
  normalizeReasoningEffort,
  VALID_REASONING_EFFORTS,
} from '../utils/llm.js';

const router = Router();

// GET /api/settings/models - 获取所有模型配置
router.get('/models', (_req, res) => {
  const db = getDb();
  const models = db.prepare('SELECT * FROM model_configs ORDER BY created_at DESC').all();
  // 脱敏 API Key
  const result = (models as any[]).map(m => ({
    ...m,
    apiKey: m.api_key ? `${m.api_key.substring(0, 6)}****${m.api_key.slice(-4)}` : '',
  }));
  res.json(result);
});

// GET /api/settings/models/active - 获取当前激活的模型
router.get('/models/active', (_req, res) => {
  const db = getDb();
  const model = db.prepare('SELECT * FROM model_configs WHERE is_active = 1').get();
  if (!model) {
    return res.json(null);
  }
  // 脱敏
  const m = model as any;
  res.json({
    ...m,
    apiKey: m.api_key ? `${m.api_key.substring(0, 6)}****${m.api_key.slice(-4)}` : '',
  });
});

// POST /api/settings/models - 创建模型配置
router.post('/models', (req, res) => {
  const { name, baseUrl, apiKey, modelId, reasoningEffort } = req.body;
  if (!name || !baseUrl || !apiKey || !modelId) {
    return res.status(400).json({ error: 'Missing required fields.' });
  }

  const hasReasoningInput = typeof reasoningEffort === 'string' && reasoningEffort.trim() !== '';
  const normalizedEffort = normalizeReasoningEffort(reasoningEffort);
  if (hasReasoningInput && !normalizedEffort) {
    return res.status(400).json({
      error: `Invalid reasoningEffort. Allowed values: ${VALID_REASONING_EFFORTS.join(', ')}.`,
    });
  }

  const db = getDb();
  const id = uuidv4();

  const transaction = db.transaction(() => {
    // 检查是否是第一个配置，如果是的话默认激活
    const countRow = db.prepare('SELECT COUNT(*) as c FROM model_configs').get() as { c: number };
    const isFirst = countRow.c === 0;
    
    const isActive = isFirst ? 1 : 0;

    db.prepare(`
      INSERT INTO model_configs (id, name, base_url, api_key, model_id, reasoning_effort, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, name, baseUrl, apiKey, modelId, normalizedEffort, isActive);
  });

  try {
    transaction();
    res.status(201).json({ id, message: 'Model configuration created.' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/settings/models/:id - 更新模型配置
router.put('/models/:id', (req, res) => {
  const { id } = req.params;
  const { name, baseUrl, apiKey, modelId, reasoningEffort } = req.body;
  if (!name || !baseUrl || !modelId) {
    return res.status(400).json({ error: 'Missing required fields.' });
  }

  const hasReasoningInput = typeof reasoningEffort === 'string' && reasoningEffort.trim() !== '';
  const normalizedEffort = normalizeReasoningEffort(reasoningEffort);
  if (hasReasoningInput && !normalizedEffort) {
    return res.status(400).json({
      error: `Invalid reasoningEffort. Allowed values: ${VALID_REASONING_EFFORTS.join(', ')}.`,
    });
  }

  const db = getDb();

  try {
    const existing = db.prepare('SELECT api_key, reasoning_effort FROM model_configs WHERE id = ?').get(id) as any;
    if (!existing) {
      return res.status(404).json({ error: 'Configuration not found.' });
    }

    let finalApiKey = existing.api_key;
    // 如果 apiKey 没有包含脱敏符，说明用户输入了新的 key
    if (apiKey && !apiKey.includes('****')) {
      finalApiKey = apiKey;
    }

    const finalReasoningEffort =
      reasoningEffort === undefined ? existing.reasoning_effort ?? null : normalizedEffort;

    db.prepare(`
      UPDATE model_configs 
      SET name = ?, base_url = ?, api_key = ?, model_id = ?, reasoning_effort = ?
      WHERE id = ?
    `).run(name, baseUrl, finalApiKey, modelId, finalReasoningEffort, id);

    res.json({ message: 'Model configuration updated.' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/settings/models/:id/activate - 激活指定模型
router.put('/models/:id/activate', (req, res) => {
  const db = getDb();
  const transaction = db.transaction(() => {
    db.prepare('UPDATE model_configs SET is_active = 0').run();
    db.prepare('UPDATE model_configs SET is_active = 1 WHERE id = ?').run(req.params.id);
  });

  try {
    transaction();
    res.json({ message: '模型已激活' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/settings/models/:id/test - 测试模型连通性
router.post('/models/:id/test', async (req, res) => {
  const db = getDb();
  const model = db.prepare('SELECT * FROM model_configs WHERE id = ?').get(req.params.id) as any;
  if (!model) {
    return res.status(404).json({ ok: false, error: 'Configuration not found' });
  }

  const apiUrl = `${model.base_url.replace(/\/$/, '')}/chat/completions`;
  const startTime = Date.now();
  const testTimeoutMs = 25000;

  // 25s 超时保护，避免请求无限挂起，同时兼容思考模型首次响应
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), testTimeoutMs);

  try {
    const requestBody = buildChatRequestBody(model, {
      messages: [{ role: 'user', content: 'Reply with the single word: OK' }],
      max_tokens: 1024, // 预留思考模型 token 空间，避免 thinking 耗尽导致 content 为空
      temperature: 0,
    });
    console.log(
      `🧪 [Test] Sending request to: ${apiUrl} | model: ${model.model_id}` +
        (requestBody.reasoning_effort ? ` | reasoning_effort: ${requestBody.reasoning_effort}` : '')
    );
    const response = await fetch(apiUrl, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${model.api_key}`,
      },
      body: JSON.stringify(requestBody),
    });

    clearTimeout(timeoutId);
    const latency = Date.now() - startTime;

    if (!response.ok) {
      const errorText = await response.text();
      const cleanError = extractApiErrorMessage(errorText);
      return res.json({ ok: false, error: `HTTP ${response.status}: ${cleanError}`, latency, requestUrl: apiUrl });
    }

    const data = (await response.json()) as any;
    // 兼容多种模型响应结构：优先取 content，回退取 reasoning_content
    const content = data.choices?.[0]?.message?.content;
    const reasoningContent = data.choices?.[0]?.message?.reasoning_content;
    const finalContent = content || reasoningContent;

    // 严格判空：undefined / null / 纯空字符串均视为失败
    if (finalContent === undefined || finalContent === null || String(finalContent).trim() === '') {
      return res.json({
        ok: false,
        error: 'Model returned empty content. The model may require a higher max_tokens value, or uses an unsupported response format.',
        latency,
        requestUrl: apiUrl,
      });
    }

    return res.json({ ok: true, latency, reply: String(finalContent).trim() });
  } catch (err: any) {
    clearTimeout(timeoutId);
    const latency = Date.now() - startTime;
    const isTimeout = err.name === 'AbortError';
    return res.json({
      ok: false,
      error: isTimeout ? `Request timed out (${Math.round(testTimeoutMs / 1000)}s)` : (err.message || 'Network connection failed'),
      latency,
      requestUrl: apiUrl,
    });
  }
});


// DELETE /api/settings/models/:id - 删除模型配置
router.delete('/models/:id', (req, res) => {
  const db = getDb();
  try {
    db.prepare('DELETE FROM model_configs WHERE id = ?').run(req.params.id);
    res.json({ message: '模型配置已删除' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
