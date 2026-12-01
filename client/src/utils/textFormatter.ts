import { safeFetchJson } from './api.js';

export interface FormatResult {
  original: string;
  formatted: string;
  hasChanges: boolean;
  changeCount: number;
  changes: string[];
}

/**
 * 请求后端进行确定性文本整理（分词与格式清洗），如果离线或接口异常则提供轻量前端降级兜底。
 */
export async function requestFormatText(text: string): Promise<FormatResult> {
  if (!text || !text.trim()) {
    return {
      original: text || '',
      formatted: '',
      hasChanges: false,
      changeCount: 0,
      changes: [],
    };
  }

  try {
    return await safeFetchJson<FormatResult>('/api/utils/format-text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
  } catch (err) {
    console.warn('Backend format-text failed, falling back to local regex cleanup:', err);
    // 降级基础清洗
    const cleaned = text
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD\u034F\u180E]/g, '')
      .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
      .replace(/[\u2028\u2029\u000B\u000C]/g, '\n')
      .replace(/([a-zA-Z]+)-\s*[\r\n]+\s*([a-zA-Z]+)/g, '$1$2')
      .replace(/[\r\n]+/g, ' ')
      .replace(/([a-zA-Z])[’‘]([a-zA-Z])/g, "$1'$2")
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\b([a-zA-Z]+n['’]t)([a-zA-Z]+)\b/gi, '$1 $2')
      .replace(/\b([a-zA-Z]+['’](?:s|re|ve|d|ll|m))([a-zA-Z]+)\b/gi, '$1 $2')
      .replace(/\b(there|here|where)(to|at|for)\b/gi, '$1 $2')
      .replace(/([a-zA-Z0-9]),([a-zA-Z])/g, '$1, $2')
      .replace(/\s{2,}/g, ' ')
      .trim();

    const hasChanges = cleaned !== text.trim();
    return {
      original: text,
      formatted: cleaned,
      hasChanges,
      changeCount: hasChanges ? 1 : 0,
      changes: hasChanges ? ['前端本地规则预处理'] : [],
    };
  }
}
