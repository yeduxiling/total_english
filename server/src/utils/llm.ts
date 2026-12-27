export type ReasoningEffort = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

export const VALID_REASONING_EFFORTS: readonly ReasoningEffort[] = [
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
];

export function normalizeReasoningEffort(value: unknown): ReasoningEffort | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  return (VALID_REASONING_EFFORTS as readonly string[]).includes(trimmed)
    ? (trimmed as ReasoningEffort)
    : null;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ModelConfigLike {
  model_id: string;
  reasoning_effort?: string | null;
}

export function buildChatRequestBody(
  modelConfig: ModelConfigLike,
  params: {
    messages: ChatMessage[];
    temperature?: number;
    max_tokens?: number;
  }
): Record<string, any> {
  const body: Record<string, any> = {
    model: modelConfig.model_id,
    messages: params.messages,
  };

  if (params.temperature !== undefined) {
    body.temperature = params.temperature;
  }
  if (params.max_tokens !== undefined) {
    body.max_tokens = params.max_tokens;
  }

  const effort = normalizeReasoningEffort(modelConfig.reasoning_effort);
  if (effort) {
    body.reasoning_effort = effort;
  }

  return body;
}

/**
 * 从多种服务商错误响应中提取可读错误信息
 * 支持：OpenAI/DeepSeek/GLM 对象格式、Google Gemini 数组格式 [{ error: { message } }]、HTML 错误页
 */
export function extractApiErrorMessage(errorText: string): string {
  if (!errorText || !errorText.trim()) {
    return 'Gateway/Service error';
  }

  if (/<[a-z][\s\S]*>/i.test(errorText)) {
    const titleMatch = errorText.match(/<title>(.*?)<\/title>/i);
    if (titleMatch && titleMatch[1]) {
      return titleMatch[1].trim();
    }
    const stripped = errorText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return stripped.length > 120 ? `${stripped.substring(0, 120)}...` : stripped;
  }

  try {
    const parsedJson = JSON.parse(errorText);
    const firstItem = Array.isArray(parsedJson) ? parsedJson[0] : parsedJson;
    const msg = firstItem?.error?.message || firstItem?.message;
    if (msg) {
      return String(msg);
    }
  } catch {
    // 非 JSON，保留原文本
  }

  return errorText.trim();
}

interface LlmRequestOptions {
  apiUrl: string;
  apiKey: string;
  requestBody: any;
  maxRetries?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
}

/**
 * 带有超时熔断、推理模型深度兼容、指数退避重试的大模型调用核心工具
 */
export async function callLlmWithRetry(options: LlmRequestOptions): Promise<string> {
  const {
    apiUrl,
    apiKey,
    requestBody,
    maxRetries = 2,
    baseDelayMs = 400,
    timeoutMs = 30000,
  } = options;

  let lastError: any = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      console.log(`📡 [LLM Call] Attempt ${attempt}/${maxRetries} to URL: ${apiUrl} (timeout: ${timeoutMs}ms)`);

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const errorText = await response.text();
        const cleanText = extractApiErrorMessage(errorText);

        const isNonRetryable = [400, 401, 403, 404].includes(response.status);
        const err = new Error(`Model API error (HTTP ${response.status}): ${cleanText || 'Gateway/Service error'}`);
        (err as any).status = response.status;
        (err as any).isNonRetryable = isNonRetryable;
        throw err;
      }

      const data = (await response.json()) as any;
      const choice = data.choices?.[0];
      const message = choice?.message;
      let rawContent = message?.content;
      const reasoningContent = message?.reasoning_content;
      const finishReason = choice?.finish_reason;

      // 1. 深度兼容推理思考模型（如 DeepSeek-R1、QwQ、O系列等）
      // 当标准 content 为空但存在 reasoning_content 时，优雅回退至 reasoning_content
      if ((rawContent === undefined || rawContent === null || rawContent.trim() === '') && reasoningContent) {
        console.log('💡 [LLM] Detected reasoning_content without standard content. Using reasoning_content fallback.');
        rawContent = reasoningContent;
      }

      // 2. 诊断 Token 长度截断
      if (finishReason === 'length' && (!rawContent || rawContent.trim() === '')) {
        throw new Error(
          `大模型达到最大 Token 长度截断（max_tokens: ${requestBody.max_tokens || 'default'}），未完成最终内容输出。`
        );
      }

      // 3. 校验空响应内容
      if (rawContent === undefined || rawContent === null || rawContent.trim() === '') {
        throw new Error('Model returned an empty or undefined response content.');
      }

      // 成功获取到非空内容
      console.log(`✅ [LLM Call] Success on attempt ${attempt}`);
      return rawContent;
    } catch (err: any) {
      let normalizedError = err;
      if (err.name === 'TimeoutError' || err.name === 'AbortError') {
        normalizedError = new Error(
          `大模型请求超时（${Math.round(timeoutMs / 1000)}秒），已触发超时熔断。可能是网络波动或大模型节点负载过高，请重试或切换更快模型。`
        );
      }

      lastError = normalizedError;
      console.warn(`⚠️ [LLM Call Attempt ${attempt}/${maxRetries} Failed]: ${normalizedError.message}`);

      // 如果是非暂时性错误（如鉴权失败 401、欠费配额超限 403、参数错误 400 等），直接快速失败，不再无效重试
      if (err.isNonRetryable) {
        break;
      }

      if (attempt < maxRetries) {
        const delay = baseDelayMs * Math.pow(2, attempt - 1);
        console.log(`⏱️ Waiting ${delay}ms before next attempt...`);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  throw lastError || new Error('All LLM call attempts failed.');
}
