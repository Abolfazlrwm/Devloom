import { buildExplainPrompt, buildSystemPrompt } from './prompt';
import type { AIProvider, AiExplainRequest, AiProviderCallOptions } from './types';

const OPENAI_CHAT_URL = 'https://api.openai.com/v1/chat/completions';

interface OpenAiResponse {
  choices?: Array<{ message?: { content?: string } }>;
}

/**
 * OpenAI chat-completions provider (BYOK).
 *
 * Sends only the system prompt and finding metadata; file contents and
 * environment values are never part of the request. The API key is used
 * for the request and never stored or logged by the core.
 */
export const openAiProvider: AIProvider = {
  id: 'openai',
  label: 'OpenAI',

  async explainFinding(
    request: AiExplainRequest,
    options: AiProviderCallOptions,
  ): Promise<string> {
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
      signal: options.signal,
    });

    if (!response.ok) {
      throw new Error(`OpenAI request failed with status ${response.status}`);
    }

    const data = (await response.json()) as OpenAiResponse;
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || content.trim() === '') {
      throw new Error('OpenAI returned an empty explanation');
    }
    return content.trim();
  },
};
