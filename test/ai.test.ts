import { afterEach, describe, expect, it, vi } from 'vitest';
import { openAiProvider } from '../src/core/ai/openaiProvider';
import { buildExplainPrompt, buildSystemPrompt } from '../src/core/ai/prompt';
import type { AiExplainRequest } from '../src/core/ai/types';

const request: AiExplainRequest = {
  finding: {
    id: 'django.debug-true',
    severity: 'error',
    category: 'security',
    title: 'Django DEBUG mode is enabled',
    detail: 'DEBUG must be False in production.',
    file: 'mysite/settings.py',
  },
  workspaceSummary: {
    languages: ['Python'],
    packageManagers: ['pip'],
    frameworks: ['Django'],
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('prompt building', () => {
  it('includes finding metadata and the workspace stack', () => {
    const prompt = buildExplainPrompt(request);
    expect(prompt).toContain('django.debug-true');
    expect(prompt).toContain('Django DEBUG mode is enabled');
    expect(prompt).toContain('mysite/settings.py');
    expect(prompt).toContain('frameworks [Django]');
  });

  it('system prompt forbids requesting secrets', () => {
    expect(buildSystemPrompt()).toContain('Never ask for secrets');
  });
});

describe('openAiProvider', () => {
  it('sends only metadata with the api key to the chat endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '  Explanation text  ' } }] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const text = await openAiProvider.explainFinding(request, {
      apiKey: 'test-key',
      model: 'test-model',
    });
    expect(text).toBe('Explanation text');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-key');
    const body = JSON.parse(init.body as string) as {
      model: string;
      messages: Array<{ role: string; content: string }>;
    };
    expect(body.model).toBe('test-model');
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[1].content).toContain('django.debug-true');
    expect(body.messages[1].content).not.toContain('SECRET_KEY=');
  });

  it('rejects on http errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) }),
    );
    await expect(
      openAiProvider.explainFinding(request, { apiKey: 'k', model: 'm' }),
    ).rejects.toThrow('status 401');
  });

  it('rejects on empty explanations', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ choices: [] }) }),
    );
    await expect(
      openAiProvider.explainFinding(request, { apiKey: 'k', model: 'm' }),
    ).rejects.toThrow('empty explanation');
  });
});
