import test from 'node:test';
import assert from 'node:assert';
import {
  buildChatRequestBody,
  extractApiErrorMessage,
  normalizeReasoningEffort,
} from './llm.js';

test('normalizeReasoningEffort handles valid, empty, and invalid values', () => {
  assert.strictEqual(normalizeReasoningEffort('low'), 'low');
  assert.strictEqual(normalizeReasoningEffort(' MINIMAL '), 'minimal');
  assert.strictEqual(normalizeReasoningEffort('xhigh'), 'xhigh');
  assert.strictEqual(normalizeReasoningEffort(''), null);
  assert.strictEqual(normalizeReasoningEffort(null), null);
  assert.strictEqual(normalizeReasoningEffort(undefined), null);
  assert.strictEqual(normalizeReasoningEffort('ultra'), null);
});

test('buildChatRequestBody omits reasoning_effort when unset and includes it when set', () => {
  const messages = [{ role: 'user' as const, content: 'Hello' }];

  const standardBody = buildChatRequestBody(
    { model_id: 'gpt-4o', reasoning_effort: null },
    { messages, temperature: 0.3, max_tokens: 4096 }
  );
  assert.strictEqual(standardBody.model, 'gpt-4o');
  assert.strictEqual(standardBody.temperature, 0.3);
  assert.strictEqual(standardBody.max_tokens, 4096);
  assert.strictEqual('reasoning_effort' in standardBody, false);

  const heliumBody = buildChatRequestBody(
    { model_id: 'gemini-helium', reasoning_effort: 'low' },
    { messages, temperature: 0.3, max_tokens: 4096 }
  );
  assert.strictEqual(heliumBody.model, 'gemini-helium');
  assert.strictEqual(heliumBody.reasoning_effort, 'low');
});

test('extractApiErrorMessage handles Google array errors, OpenAI object errors, and HTML', () => {
  const geminiArrayErr = JSON.stringify([
    {
      error: {
        code: 503,
        message: 'This model is currently experiencing high demand.',
        status: 'UNAVAILABLE',
      },
    },
  ]);
  assert.strictEqual(
    extractApiErrorMessage(geminiArrayErr),
    'This model is currently experiencing high demand.'
  );

  const openaiObjErr = JSON.stringify({
    error: { message: 'Incorrect API key provided' },
  });
  assert.strictEqual(
    extractApiErrorMessage(openaiObjErr),
    'Incorrect API key provided'
  );

  const htmlErr = '<html><head><title>502 Bad Gateway</title></head><body>Oops</body></html>';
  assert.strictEqual(extractApiErrorMessage(htmlErr), '502 Bad Gateway');
});
