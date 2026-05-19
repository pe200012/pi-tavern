import { describe, expect, it } from 'vitest';
import {
  createInitialStoryState,
  createStateSummary,
  resetStoryState,
  updateStoryStateAfterTurn,
} from '../../.pi/extensions/preset2agent/state.js';
import type { ResolvedGenerateStoryParams, StoryRuntimeState } from '../../.pi/extensions/preset2agent/types.js';
import type { RuntimeTurnResult } from '../../src/types.js';

function params(): ResolvedGenerateStoryParams {
  return {
    nextUserMessage: 'We entered Eldoria.',
    presetPath: '夏瑾 双鱼座 Beta 0.40.json',
    cardPath: 'default_Seraphina.png',
    profile: 100001,
    userName: 'User',
    charName: 'Seraphina',
    provider: { mode: 'currentPiModel' },
    returnMode: 'story',
    includeTraceSummary: true,
    persistState: true,
    resetState: false,
    worldInfoScanText: [],
  };
}

function runtimeResult(text: string): RuntimeTurnResult {
  return {
    plan: {
      messages: [],
      activeNodes: [],
      trace: {
        regexScripts: [],
        worldInfo: { activatedEntryIds: ['wi-1'] },
      },
    },
    output: { text, statusBlocks: [], actionOptions: [], variablePatches: [] },
    stateAfter: { variables: { local: { output: 'yes' }, global: {}, outlets: {} } },
  } as unknown as RuntimeTurnResult;
}

describe('preset2agent extension story state', () => {
  it('creates initial state from resolved params', () => {
    const state = createInitialStoryState(params(), 'state-1', '2026-05-19T00:00:00.000Z');

    expect(state).toMatchObject({
      version: 1,
      stateId: 'state-1',
      presetPath: '夏瑾 双鱼座 Beta 0.40.json',
      cardPath: 'default_Seraphina.png',
      profile: 100001,
      userName: 'User',
      charName: 'Seraphina',
      historyMessages: [],
      variables: { local: {}, global: {}, outlets: {} },
    });
  });

  it('updates history, variables, and trace summary after a turn', () => {
    const initial = createInitialStoryState(params(), 'state-1', '2026-05-19T00:00:00.000Z');
    const next = updateStoryStateAfterTurn(initial, params(), runtimeResult('Story output'), '2026-05-19T01:00:00.000Z');

    expect(next.historyMessages).toEqual([
      { role: 'user', content: 'We entered Eldoria.' },
      { role: 'assistant', content: 'Story output' },
    ]);
    expect(next.variables.local.output).toBe('yes');
    expect(next.lastTraceSummary).toMatchObject({
      messageCount: 0,
      activeNodeCount: 0,
      worldInfoActivatedCount: 1,
      textLength: 12,
    });
  });

  it('summarizes and resets state', () => {
    const state: StoryRuntimeState = updateStoryStateAfterTurn(
      createInitialStoryState(params(), 'state-1', '2026-05-19T00:00:00.000Z'),
      params(),
      runtimeResult('Story output'),
      '2026-05-19T01:00:00.000Z',
    );

    expect(createStateSummary(state, { includeHistory: false, includeVariables: false, includeLastTrace: true })).toMatchObject({
      stateId: 'state-1',
      historyLength: 2,
      lastUserMessage: 'We entered Eldoria.',
      lastAssistantLength: 12,
      lastTraceSummary: state.lastTraceSummary,
    });

    const reset = resetStoryState(state, 'state-2', '2026-05-19T02:00:00.000Z');
    expect(reset.historyMessages).toEqual([]);
    expect(reset.variables).toEqual({ local: {}, global: {}, outlets: {} });
    expect(reset.stateId).toBe('state-2');
  });
});
