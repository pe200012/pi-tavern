import { describe, expect, it } from 'vitest';
import { DEFAULT_EXTENSION_CONFIG } from '../../.pi/extensions/preset2agent/config.js';
import { executeGenerateStory } from '../../.pi/extensions/preset2agent/generate.js';
import type { ChatCompletionProvider } from '../../src/types.js';

function provider(text = 'Generated story {{setvar::mood::calm}}'): ChatCompletionProvider {
  return {
    name: 'test-provider',
    async complete(request) {
      return { id: 'response', model: request.model, text, raw: { request } };
    },
  };
}

describe('executeGenerateStory', () => {
  it('runs the runtime with config defaults and returns terminating story result', async () => {
    const result = await executeGenerateStory({
      cwd: process.cwd(),
      config: DEFAULT_EXTENSION_CONFIG,
      params: { nextUserMessage: 'We entered Eldoria and found the glade.' },
      state: undefined,
      providerFactory: async () => ({ provider: provider(), modelLabel: 'audit-model' }),
      now: () => '2026-05-19T00:00:00.000Z',
      stateIdFactory: () => 'state-1',
    });

    expect(result.toolResult.terminate).toBe(true);
    expect(result.toolResult.content[0]!.type).toBe('text');
    expect(result.details.story).toContain('Generated story');
    expect(result.nextState!.historyMessages).toHaveLength(3);
    expect(result.nextState!.historyMessages[0]!.content).toContain('You wake with a start');
    expect(result.nextState!.variables.local.mood).toBe('calm');
    expect(result.details.planSummary.messageCount).toBe(25);
  });

  it('returns plan details and skips provider in plan mode', async () => {
    let called = false;
    const result = await executeGenerateStory({
      cwd: process.cwd(),
      config: DEFAULT_EXTENSION_CONFIG,
      params: { nextUserMessage: 'Inspect plan.', returnMode: 'plan', persistState: false },
      state: undefined,
      providerFactory: async () => {
        called = true;
        return { provider: provider(), modelLabel: 'audit-model' };
      },
      now: () => '2026-05-19T00:00:00.000Z',
      stateIdFactory: () => 'state-1',
    });

    expect(called).toBe(false);
    expect(result.toolResult.terminate).toBe(false);
    expect(result.details.runtimeResult).toBeDefined();
    expect(result.nextState).toBeUndefined();
  });

  it('returns serialized plan content in plan mode', async () => {
    const result = await executeGenerateStory({
      cwd: process.cwd(),
      config: DEFAULT_EXTENSION_CONFIG,
      params: { nextUserMessage: 'Inspect plan.', returnMode: 'plan', persistState: false },
      state: undefined,
      providerFactory: async () => ({ provider: provider(), modelLabel: 'audit-model' }),
      now: () => '2026-05-19T00:00:00.000Z',
      stateIdFactory: () => 'state-1',
    });

    const content = JSON.parse(result.toolResult.content[0]!.text) as { returnMode: string; plan: { messages: unknown[] } };
    expect(content.returnMode).toBe('plan');
    expect(content.plan.messages).toHaveLength(25);
  });

  it('respects includeTraceSummary=false for story output', async () => {
    const result = await executeGenerateStory({
      cwd: process.cwd(),
      config: { ...DEFAULT_EXTENSION_CONFIG, output: { ...DEFAULT_EXTENSION_CONFIG.output, includeTraceSummary: false } },
      params: { nextUserMessage: 'Quiet output.' },
      state: undefined,
      providerFactory: async () => ({ provider: provider('Quiet story'), modelLabel: 'audit-model' }),
      now: () => '2026-05-19T00:00:00.000Z',
      stateIdFactory: () => 'state-1',
    });

    expect(result.toolResult.content[0]!.text).toBe('Quiet story');
  });

  it('uses explicit history as a fresh replay boundary for variables and state id', async () => {
    const first = await executeGenerateStory({
      cwd: process.cwd(),
      config: DEFAULT_EXTENSION_CONFIG,
      params: { nextUserMessage: 'First step.' },
      state: undefined,
      providerFactory: async () => ({ provider: provider('First story {{setvar::mood::old}}'), modelLabel: 'audit-model' }),
      now: () => '2026-05-19T00:00:00.000Z',
      stateIdFactory: () => 'state-1',
    });

    const replay = await executeGenerateStory({
      cwd: process.cwd(),
      config: DEFAULT_EXTENSION_CONFIG,
      params: {
        nextUserMessage: 'Replay step.',
        historyMessages: [{ role: 'user', content: 'Fresh override.' }],
      },
      state: first.nextState,
      providerFactory: async () => ({ provider: provider('Replay story'), modelLabel: 'audit-model' }),
      now: () => '2026-05-19T00:01:00.000Z',
      stateIdFactory: () => 'state-2',
    });

    expect(replay.details.stateId).toBe('state-2');
    expect(replay.nextState!.variables.local.mood).toBeUndefined();
    expect(replay.nextState!.historyMessages.map((message) => message.content)).toContain('Fresh override.');
  });

  it('continues from persisted state on the second generation', async () => {
    const first = await executeGenerateStory({
      cwd: process.cwd(),
      config: DEFAULT_EXTENSION_CONFIG,
      params: { nextUserMessage: 'First step.' },
      state: undefined,
      providerFactory: async () => ({ provider: provider('First story'), modelLabel: 'audit-model' }),
      now: () => '2026-05-19T00:00:00.000Z',
      stateIdFactory: () => 'state-1',
    });

    const second = await executeGenerateStory({
      cwd: process.cwd(),
      config: DEFAULT_EXTENSION_CONFIG,
      params: { nextUserMessage: 'Second step.' },
      state: first.nextState,
      providerFactory: async () => ({ provider: provider('Second story'), modelLabel: 'audit-model' }),
      now: () => '2026-05-19T00:01:00.000Z',
      stateIdFactory: () => 'state-2',
    });

    expect(second.nextState!.historyMessages[0]!.content).toContain('You wake with a start');
    expect(second.nextState!.historyMessages.map((message) => message.content)).toContain('First story');
    expect(second.nextState!.historyMessages.at(-1)).toEqual({ role: 'assistant', content: 'Second story' });
  });
});
