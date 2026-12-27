import { getDb } from '../db/init.js';
import { parseLlmResponse } from '../utils/json.js';
import { buildChatRequestBody, callLlmWithRetry } from '../utils/llm.js';

interface ExistingMeaning {
  id: string;
  contextual_meaning: string;
}

/**
 * Focused semantic comparison: asks the LLM whether a new contextual meaning
 * is semantically equivalent to any of the existing meanings for the same word.
 *
 * Returns the matched meaning ID if a match is found, or null if it's a genuinely new meaning.
 */
export async function compareMeanings(
  word: string,
  newMeaning: string,
  existingMeanings: ExistingMeaning[]
): Promise<string | null> {
  if (!existingMeanings.length) return null;

  const db = getDb();

  const modelConfig = db.prepare('SELECT * FROM model_configs WHERE is_active = 1').get() as any;
  if (!modelConfig) return null;

  const meaningsListText = existingMeanings
    .map((m, i) => `[${i + 1}] ID: "${m.id}" | Meaning: "${m.contextual_meaning}"`)
    .join('\n');

  const systemPrompt = `You are a precise English lexicographer. Your ONLY task is to determine whether a new definition is semantically equivalent to any existing definition in the list.

Two definitions are "semantically equivalent" if they describe the SAME general dictionary sense of the word, even if:
- They use different wording or vocabulary
- One is more detailed than the other
- They emphasize different aspects of the same core meaning

They are NOT equivalent if they describe genuinely different senses (e.g., "run" as in "to move quickly on foot" vs "run" as in "to operate a machine").

You MUST output strictly a JSON object with no extra text:
{
  "matchedId": "the ID of the matching existing meaning, or null if no match",
  "reason": "brief explanation of why they match or don't match"
}`;

  const userPrompt = `Word: "${word}"

New meaning to check:
"${newMeaning}"

Existing meanings in dictionary:
${meaningsListText}

Is the new meaning semantically equivalent to any existing meaning? If yes, return the matching ID. If no, return null.`;

  const apiUrl = `${modelConfig.base_url.replace(/\/$/, '')}/chat/completions`;
  const requestBody = buildChatRequestBody(modelConfig, {
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.1,
    max_tokens: 2048,
  });

  try {
    const rawContent = await callLlmWithRetry({
      apiUrl,
      apiKey: modelConfig.api_key,
      requestBody,
      timeoutMs: 15000,
      maxRetries: 1,
    });

    const parsed = parseLlmResponse<{ matchedId: string | null; reason: string }>(rawContent);

    if (parsed.matchedId) {
      // Validate that the returned ID is actually one of the existing meaning IDs
      const validIds = existingMeanings.map(m => m.id);
      if (validIds.includes(parsed.matchedId)) {
        console.log(`🔗 [Meaning Compare] Matched existing meaning for "${word}": ${parsed.reason}`);
        return parsed.matchedId;
      } else {
        console.warn(`⚠️ [Meaning Compare] LLM returned invalid ID "${parsed.matchedId}" — ignoring`);
        return null;
      }
    }

    return null;
  } catch (err: any) {
    console.warn(`⚠️ [Meaning Compare] Comparison failed for "${word}": ${err.message}`);
    return null;
  }
}
