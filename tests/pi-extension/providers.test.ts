import { describe, expect, it } from 'vitest';
import {
  createOpenAIProviderFromOverride,
  getProviderModelLabel,
  resolveApiKey,
  toPiContext,
} from '../../.pi/extensions/preset2agent/providers.js';

describe('preset2agent extension providers', () => {
  it('resolves api key from explicit value or env var', () => {
    process.env.PRESET2AGENT_TEST_KEY = 'from-env';
    expect(resolveApiKey({ apiKey: 'direct' })).toBe('direct');
    expect(resolveApiKey({ apiKeyEnv: 'PRESET2AGENT_TEST_KEY' })).toBe('from-env');
    expect(resolveApiKey({})).toBeUndefined();
    delete process.env.PRESET2AGENT_TEST_KEY;
  });

  it('converts provider requests into Pi contexts with systemPrompt and typed chat messages', () => {
    const context = toPiContext({
      model: 'model',
      stream: false,
      metadata: { presetName: 'preset', profileId: 1, generationType: 'normal' },
      messages: [
        { role: 'system', content: 'system one' },
        { role: 'user', content: 'hello' },
        { role: 'assistant', content: 'world' },
        { role: 'system', content: 'system two' },
      ],
    }, { id: 'gemini', provider: 'google', api: 'google' }, 123);

    expect(context.systemPrompt).toBe('system one\n\nsystem two');
    expect(context.messages.map((message) => message.role)).toEqual(['user', 'assistant']);
    expect(context.messages[0]).toMatchObject({ role: 'user', content: [{ type: 'text', text: 'hello' }], timestamp: 123 });
    expect(context.messages[1]).toMatchObject({ role: 'assistant', model: 'gemini', provider: 'google', stopReason: 'stop' });
  });

  it('creates OpenAI-compatible provider from override without exposing api key in label', async () => {
    const calls: unknown[] = [];
    const provider = createOpenAIProviderFromOverride(
      { mode: 'openaiCompatible', endpoint: 'http://127.0.0.1:8020/v1/chat/completions', model: 'audit-model', apiKey: 'secret' },
      async (url, init) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ id: 'resp', model: 'audit-model', choices: [{ message: { content: 'story' } }] }), { status: 200 });
      },
    );

    const response = await provider.complete({
      model: 'audit-model',
      messages: [{ role: 'user', content: 'hello' }],
      stream: false,
      metadata: { presetName: 'preset', profileId: 100001, generationType: 'normal' },
    });

    expect(response.text).toBe('story');
    expect(calls).toHaveLength(1);
    expect(getProviderModelLabel({ mode: 'openaiCompatible', endpoint: 'http://x', model: 'audit-model', apiKey: 'secret' })).toBe('audit-model');
  });
});
