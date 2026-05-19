import { describe, expect, it } from 'vitest';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import preset2agentExtension from '../../.pi/extensions/preset2agent/index.js';
import { STORY_STATE_CUSTOM_TYPE } from '../../.pi/extensions/preset2agent/state.js';
import type { StoryRuntimeState } from '../../.pi/extensions/preset2agent/types.js';

function storyState(stateId: string, historyText: string): StoryRuntimeState {
  return {
    version: 1,
    stateId,
    presetPath: '夏瑾 双鱼座 Beta 0.40.json',
    cardPath: 'default_Seraphina.png',
    profile: 100001,
    userName: 'User',
    charName: 'Seraphina',
    historyMessages: [{ role: 'user', content: historyText }],
    variables: { local: {}, global: {}, outlets: {} },
    updatedAt: '2026-05-19T00:00:00.000Z',
  };
}

describe('preset2agent extension entry point', () => {
  it('registers generate, get-state, reset tools and state command', () => {
    const tools: Array<{ name: string; description: string; parameters: { required?: string[]; properties?: Record<string, unknown> } }> = [];
    const commands: Array<{ name: string; description: string }> = [];
    const pi = {
      registerTool(tool: { name: string; description: string; parameters: { required?: string[]; properties?: Record<string, unknown> } }) {
        tools.push(tool);
      },
      registerCommand(name: string, config: { description: string }) {
        commands.push({ name, description: config.description });
      },
    };

    preset2agentExtension(pi as unknown as ExtensionAPI);

    expect(tools.map((tool) => tool.name)).toEqual([
      'preset2agent_generate_story',
      'preset2agent_get_story_state',
      'preset2agent_reset_story_state',
    ]);
    expect(commands.map((c) => c.name)).toEqual(['preset2agent-state']);
    expect(tools[0]!.description).toContain('Generate the next story response');
    expect(tools[0]!.parameters.required).toEqual(['nextUserMessage']);
    expect(tools[0]!.parameters.properties).toHaveProperty('provider');
    expect(tools[2]!.parameters.required).toEqual(['confirm']);
  });

  it('prefers branch-local persisted state over in-memory fallback', async () => {
    const branchState = storyState('branch-state', 'branch timeline');
    const appended: Array<{ type: string; data: unknown }> = [];
    const tools: Array<{ name: string; execute: (...args: unknown[]) => Promise<{ details?: unknown }> }> = [];
    const pi = {
      registerTool(tool: { name: string; execute: (...args: unknown[]) => Promise<{ details?: unknown }> }) {
        tools.push(tool);
      },
      registerCommand() {},
      appendEntry(type: string, data: unknown) {
        appended.push({ type, data });
      },
    };

    preset2agentExtension(pi as unknown as ExtensionAPI);
    const resetTool = tools.find((tool) => tool.name === 'preset2agent_reset_story_state')!;
    const getTool = tools.find((tool) => tool.name === 'preset2agent_get_story_state')!;
    const ctx = {
      sessionManager: {
        getBranch: () => [{ type: 'custom', customType: STORY_STATE_CUSTOM_TYPE, data: branchState }],
      },
    };

    await resetTool.execute('reset-call', { confirm: 'reset' }, undefined, undefined, ctx);
    expect(appended).toHaveLength(1);

    const result = await getTool.execute('get-call', { includeHistory: true }, undefined, undefined, ctx);
    expect(result.details).toMatchObject({ stateId: 'branch-state', historyMessages: [{ content: 'branch timeline' }] });
  });
});
