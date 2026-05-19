import { describe, expect, it } from 'vitest';
import { createDefaultRuntimeState } from '../src/macro.js';
import { parsePreset } from '../src/parser.js';
import { selectPromptOrderProfile } from '../src/profile.js';
import { runPresetAgentTurn } from '../src/runtime.js';
import { readSamplePreset, sampleFiles } from './fixtures.js';

function xiajinBundle() {
  const raw = readSamplePreset('xiajin');
  const bundle = parsePreset(raw, { sourcePath: sampleFiles.xiajin });
  const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
    characterId: 100001,
  });
  return { bundle, profile };
}

describe('runPresetAgentTurn', () => {
  it('returns plan, provider request, parsed output, state, and runtime trace', async () => {
    const { bundle, profile } = xiajinBundle();
    const runtimeState = createDefaultRuntimeState({
      userName: 'User',
      charName: 'Seraphina',
      latestUserMessage: 'We entered Eldoria.',
    });

    const result = await runPresetAgentTurn({
      bundle,
      profile,
      runtimeState,
      provider: {
        name: 'test-provider',
        async complete(request) {
          return {
            id: 'test-response',
            model: request.model,
            text: '<StatusBlock>地点：Eldoria</StatusBlock> {{setvar::mood::calm}}',
            raw: { ok: true },
            usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
          };
        },
      },
      providerOptions: { model: 'audit-model' },
      historyMessages: [
        { role: 'user', content: 'We entered Eldoria.', sourceNodeIds: ['history:user'], slot: 'relative' },
      ],
    });

    expect(result.plan.messages.length).toBeGreaterThan(0);
    expect(result.providerRequest.model).toBe('audit-model');
    expect(result.providerRequest.messages).toEqual(result.plan.messages.map(({ role, content }) => ({ role, content })));
    expect(result.output.text).toContain('<StatusBlock>');
    expect(result.output.statusBlocks[0]!.content).toBe('地点：Eldoria');
    expect(result.stateAfter.variables.local.mood).toBe('calm');
    expect(result.trace.provider.name).toBe('test-provider');
    expect(result.trace.output.variablePatchCount).toBe(1);
  });

  it('uses rendered model settings in the provider request', async () => {
    const { bundle, profile } = xiajinBundle();
    const seenModels: string[] = [];

    const result = await runPresetAgentTurn({
      bundle,
      profile,
      runtimeState: createDefaultRuntimeState({ userName: 'User', charName: 'Seraphina' }),
      provider: {
        name: 'capture-provider',
        async complete(request) {
          seenModels.push(request.model);
          return { id: 'resp-2', model: 'resolved-audit-model', text: 'plain output', raw: {} };
        },
      },
      providerOptions: { model: 'audit-model', stream: false },
    });

    expect(seenModels).toEqual(['audit-model']);
    expect(result.providerRequest.temperature).toBe(1);
    expect(result.providerRequest.topP).toBe(1);
    expect(result.providerRequest.maxTokens).toBe(32000);
    expect(result.trace.provider.messageCount).toBe(result.plan.messages.length);
    expect(result.trace.provider.model).toBe('resolved-audit-model');
    expect(result.trace.output.textLength).toBe('plain output'.length);
  });

  it('carries render-time variable changes into the post-output runtime state', async () => {
    const raw = {
      prompts: [
        {
          identifier: 'stateful',
          name: 'Stateful prompt',
          role: 'system' as const,
          content: '{{setvar::rendered::from-render}}{{trim}}stateful prompt',
          enabled: true,
        },
      ],
      prompt_order: [
        {
          character_id: 100001,
          order: [{ identifier: 'stateful', enabled: true }],
        },
      ],
    };
    const bundle = parsePreset(raw, { sourcePath: 'runtime-stateful.json' });
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
      characterId: 100001,
    });
    const runtimeState = createDefaultRuntimeState({
      variables: {
        local: { existing: 'kept' },
        global: {},
        outlets: { facts: 'kept outlet' },
      },
    });

    const result = await runPresetAgentTurn({
      bundle,
      profile,
      runtimeState,
      provider: {
        name: 'state-provider',
        async complete(request) {
          return {
            id: 'state-response',
            model: request.model,
            text: '{{setvar::output::from-output}}',
            raw: {},
          };
        },
      },
      providerOptions: { model: 'audit-model' },
    });

    expect(result.plan.variablesAfterRender.local.rendered).toBe('from-render');
    expect(result.stateAfter.variables.local.existing).toBe('kept');
    expect(result.stateAfter.variables.local.rendered).toBe('from-render');
    expect(result.stateAfter.variables.local.output).toBe('from-output');
    expect(result.stateAfter.variables.outlets.facts).toBe('kept outlet');
    expect(runtimeState.variables.local.rendered).toBeUndefined();
  });
});
