import { describe, expect, it } from 'vitest';
import { createOpenAICompatibleProvider } from '../src/provider.js';
import type { ProviderRequest } from '../src/types.js';

function request(): ProviderRequest {
  return {
    model: 'audit-model',
    messages: [{ role: 'user', content: 'hello' }],
    temperature: 1,
    topP: 1,
    maxTokens: 128,
    stream: false,
    metadata: { presetName: 'preset', profileId: 100001, generationType: 'normal' },
  };
}

describe('createOpenAICompatibleProvider', () => {
  it('posts chat completion payload and extracts message content', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const provider = createOpenAICompatibleProvider({
      name: 'openai-compatible',
      endpoint: 'http://127.0.0.1:8020/v1/chat/completions',
      apiKey: 'secret',
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), init: init! });
        return new Response(JSON.stringify({
          id: 'resp-1',
          model: 'audit-model',
          choices: [{ message: { content: 'model output' } }],
          usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      },
    });

    const response = await provider.complete(request());

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('http://127.0.0.1:8020/v1/chat/completions');
    expect(calls[0]!.init.method).toBe('POST');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer secret');
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({
      model: 'audit-model',
      messages: [{ role: 'user', content: 'hello' }],
      temperature: 1,
      top_p: 1,
      max_tokens: 128,
      stream: false,
    });
    expect(response.text).toBe('model output');
    expect(response.usage).toEqual({ promptTokens: 3, completionTokens: 2, totalTokens: 5 });
  });

  it('throws a descriptive error for non-2xx responses', async () => {
    const provider = createOpenAICompatibleProvider({
      endpoint: 'http://127.0.0.1:8020/v1/chat/completions',
      fetchImpl: async () => new Response('bad gateway', { status: 502 }),
    });

    await expect(provider.complete(request())).rejects.toThrow(
      'OpenAI-compatible provider request failed: 502 bad gateway',
    );
  });

  it('extracts legacy text choices when message content is absent', async () => {
    const provider = createOpenAICompatibleProvider({
      endpoint: 'http://127.0.0.1:8020/v1/chat/completions',
      fetchImpl: async () => new Response(JSON.stringify({
        id: 'resp-text',
        model: 'audit-model',
        choices: [{ text: 'legacy text output' }],
      }), { status: 200 }),
    });

    const response = await provider.complete(request());

    expect(response.text).toBe('legacy text output');
  });

  it('rejects streaming requests with a clear unsupported error', async () => {
    const provider = createOpenAICompatibleProvider({
      endpoint: 'http://127.0.0.1:8020/v1/chat/completions',
      fetchImpl: async () => new Response('{}', { status: 200 }),
    });

    await expect(provider.complete({ ...request(), stream: true })).rejects.toThrow(
      'OpenAI-compatible provider streaming requires a streaming-capable adapter',
    );
  });
});
