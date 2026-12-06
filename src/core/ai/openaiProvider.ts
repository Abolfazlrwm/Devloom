import { buildExplainPrompt, buildSystemPrompt } from './prompt';
import type { AIProvider, AiExplainRequest, AiProviderCallOptions } from './types';

const OPENAI_CHAT_URL = 'https://api.openai.com/v1/chat/completions';

/** Default upper bound for one explanation request. */
export const DEFAULT_AI_TIMEOUT_MS = 30_000;

interface OpenAiResponse {
  choices?: Array<{ message?: { content?: string } }>;
}

/** Human-readable hint for the HTTP statuses users actually hit. */
function statusHint(status: number): string {
  if (status === 401) return ' (invalid or revoked API key)';
  if (status === 403) return ' (the key has no access to this model or project)';
  if (status === 404) return ' (unknown model; check devloom.ai.model)';
  if (status === 429) return ' (rate limit or quota exceeded)';
  if (status >= 500) return ' (OpenAI service error; try again later)';
  return '';
}

/**
 * OpenAI chat-completions provider (BYOK).
 *
 * Sends only the system prompt and finding metadata; file contents and
 * environment values are never part of the request. The API key is used
 * for the request and never stored or logged by the core.
 *
 * The request is bounded by `timeoutMs`: without it a stalled connection
 * would leave the progress notification spinning indefinitely. A caller
 * abort still surfaces as an `AbortError` (the UI treats it as "cancelled");
 * a timeout surfaces as a regular, explanatory error.
 */
export const openAiProvider: AIProvider = {
  id: 'openai',
  label: 'OpenAI',

  async explainFinding(request: AiExplainRequest, options: AiProviderCallOptions): Promise<string> {
    const timeoutMs = options.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    // AbortSignal.any() is unavailable on the Node 18 runtime of older
    // VS Code builds, so forward the caller's signal by hand.
    const forwardAbort = (): void => controller.abort();
    if (options.signal?.aborted === true) controller.abort();
    options.signal?.addEventListener('abort', forwardAbort, { once: true });

    try {
      const response = await fetch(OPENAI_CHAT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${options.apiKey}`,
        },
        body: JSON.stringify({
          model: options.model,
          messages: [
            { role: 'system', content: buildSystemPrompt() },
            { role: 'user', content: buildExplainPrompt(request) },
          ],
          temperature: 0.2,
          max_tokens: 500,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(
          `OpenAI request failed with status ${response.status}${statusHint(response.status)}`,
        );
      }

      const data = (await response.json()) as OpenAiResponse;
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || content.trim() === '') {
        throw new Error('OpenAI returned an empty explanation');
      }
      return content.trim();
    } catch (error) {
      if (timedOut) {
        const limit = timeoutMs >= 1000 ? `${Math.round(timeoutMs / 1000)}s` : `${timeoutMs}ms`;
        throw new Error(`OpenAI request timed out after ${limit}`);
      }
      throw error;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
    }
  },
};
