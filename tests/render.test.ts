import { describe, expect, it } from 'vitest';
import type { ActivePromptNode, MacroTrace } from '../src/types.js';
import { createDefaultRuntimeState } from '../src/macro.js';
import { parsePreset } from '../src/parser.js';
import { selectPromptOrderProfile } from '../src/profile.js';
import {
  normalizeRole,
  renderPromptPlan,
  resolveNodeContent,
  toPromptMessage,
} from '../src/render.js';
import type { RenderPromptPlanInput } from '../src/render.js';
import { readSamplePreset, sampleFiles } from './fixtures.js';

// ── helpers ─────────────────────────────────────────────────────

function xiajinInput(): RenderPromptPlanInput {
  const raw = readSamplePreset('xiajin');
  const bundle = parsePreset(raw, { sourcePath: sampleFiles.xiajin });
  const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
    characterId: 100001,
  });
  return { bundle, profile };
}

function duorenInput(): RenderPromptPlanInput {
  const raw = readSamplePreset('duoren');
  const bundle = parsePreset(raw, { sourcePath: sampleFiles.duoren });
  const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
    characterId: 100001,
  });
  return { bundle, profile };
}

/** Find setvar operations in a MacroTrace array. */
function setvarOps(trace: MacroTrace[]): MacroTrace[] {
  return trace.filter((t) => t.operation === 'setvar');
}

// ── unit: normalizeRole ─────────────────────────────────────────

describe('normalizeRole', () => {
  it.each([
    ['assistant', 'assistant'],
    ['model', 'assistant'],
    ['user', 'user'],
    ['system', 'system'],
    ['tool', 'system'],
    ['', 'system'],
  ] as const)('%s → %s', (input, expected) => {
    expect(normalizeRole(input)).toBe(expected);
  });
});

// ── unit: resolveNodeContent ────────────────────────────────────

describe('resolveNodeContent', () => {
  const baseNode = {
    id: 'x',
    identifier: 'x',
    content: 'original content',
    marker: true,
    role: 'system' as const,
    sourceIndex: 0,
    name: 'Test',
    systemPrompt: false,
    forbidOverrides: false,
    injection: { mode: 'relative' as const, position: 0 as const, depth: 0, order: 0 },
    tags: [],
    source: 'preset-prompt' as const,
    enabled: true,
    raw: {},
  };

  it('returns dynamic slot content for marker node when slot is defined', () => {
    const result = resolveNodeContent(baseNode, { x: 'dynamic override' });
    expect(result).toBe('dynamic override');
  });

  it('falls back to node.content when marker slot is undefined', () => {
    const result = resolveNodeContent(baseNode, {});
    expect(result).toBe('original content');
  });

  it('always returns node.content for non-marker nodes', () => {
    const nonMarker = { ...baseNode, marker: false };
    const result = resolveNodeContent(nonMarker, { x: 'dynamic override' });
    expect(result).toBe('original content');
  });

  it('returns node.content when dynamic slot is empty string', () => {
    // empty string !== undefined, so it's a valid slot override
    const result = resolveNodeContent(baseNode, { x: '' });
    expect(result).toBe('');
  });
});

// ── unit: toPromptMessage ───────────────────────────────────────

describe('toPromptMessage', () => {
  it('maps a relative-slot assistant node to a PromptMessage', () => {
    const msg = toPromptMessage({
      activeNode: {
        node: {
          id: 'n1',
          identifier: 'n1',
          role: 'assistant',
          injection: { mode: 'relative', position: 0, depth: 0, order: 0 },
        } as ActivePromptNode['node'],
        orderIndex: 0,
        enabledBy: 'prompt_order',
        diagnostics: [],
      },
      renderedContent: 'Hello',
      macroTrace: [],
    });
    expect(msg).toEqual({
      role: 'assistant',
      content: 'Hello',
      sourceNodeIds: ['n1'],
      slot: 'relative',
    });
  });

  it('normalizes model role to assistant', () => {
    const msg = toPromptMessage({
      activeNode: {
        node: {
          id: 'n2',
          identifier: 'n2',
          role: 'model',
          injection: { mode: 'relative', position: 0, depth: 0, order: 0 },
        } as ActivePromptNode['node'],
        orderIndex: 0,
        enabledBy: 'prompt_order',
        diagnostics: [],
      },
      renderedContent: 'Hi',
      macroTrace: [],
    });
    expect(msg.role).toBe('assistant');
  });

  it('maps in-chat node to slot "in-chat"', () => {
    const msg = toPromptMessage({
      activeNode: {
        node: {
          id: 'n3',
          identifier: 'n3',
          role: 'system',
          injection: { mode: 'in-chat', position: 1, depth: 0, order: 0 },
        } as ActivePromptNode['node'],
        orderIndex: 0,
        enabledBy: 'prompt_order',
        diagnostics: [],
      },
      renderedContent: 'In chat content',
      macroTrace: [],
    });
    expect(msg.slot).toBe('in-chat');
  });
});

// ── integration: 夏瑾 profile 100001 render ─────────────────────

describe('夏瑾 profile 100001 render', () => {
  it('profileId is 100001', () => {
    const plan = renderPromptPlan(xiajinInput());
    expect(plan.meta.profileId).toBe(100001);
  });

  it('activeNodes count is 32', () => {
    const plan = renderPromptPlan(xiajinInput());
    expect(plan.activeNodes).toHaveLength(32);
  });

  it('trace.activeNodeIds count is 32', () => {
    const plan = renderPromptPlan(xiajinInput());
    expect(plan.trace.activeNodeIds).toHaveLength(32);
  });

  it('messages count is greater than 0', () => {
    const plan = renderPromptPlan(xiajinInput());
    expect(plan.messages.length).toBeGreaterThan(0);
  });

  it('macroTrace contains setvar operations', () => {
    const plan = renderPromptPlan(xiajinInput());
    const setvars = setvarOps(plan.trace.macroTrace);
    expect(setvars.length).toBeGreaterThan(0);
  });

  it('variablesAfterRender.local.wordsCloud equals 不少于1000', () => {
    const plan = renderPromptPlan(xiajinInput());
    expect(plan.variablesAfterRender.local.wordsCloud).toBe('不少于1000');
  });

  it('generationType defaults to "normal"', () => {
    const plan = renderPromptPlan(xiajinInput());
    expect(plan.meta.generationType).toBe('normal');
  });

  it('budget is present and has expected shape', () => {
    const plan = renderPromptPlan(xiajinInput());
    expect(plan.budget.maxContextTokens).toBeGreaterThan(0);
    expect(plan.budget.usedTokens).toBeGreaterThan(0);
    expect(plan.budget.tokenCounter).toBe('approx-chars-div-4');
    expect(plan.budget.messageReports.length).toBe(plan.messages.length);
  });

  it('trace.hookSummary includes hook kind/name/enabled', () => {
    const plan = renderPromptPlan(xiajinInput());
    for (const h of plan.trace.hookSummary) {
      expect(h).toHaveProperty('kind');
      expect(h).toHaveProperty('name');
      expect(h).toHaveProperty('enabled');
    }
  });
});

// ── integration: 双人成行 profile 100001 render ────────────────

describe('双人成行 profile 100001 render', () => {
  it('activeNodes count is 76', () => {
    const plan = renderPromptPlan(duorenInput());
    expect(plan.activeNodes).toHaveLength(76);
  });

  it('exactly 1 message has slot "in-chat"', () => {
    const plan = renderPromptPlan(duorenInput());
    const inChatMessages = plan.messages.filter((m) => m.slot === 'in-chat');
    expect(inChatMessages).toHaveLength(1);
  });

  it('profileId is 100001', () => {
    const plan = renderPromptPlan(duorenInput());
    expect(plan.meta.profileId).toBe(100001);
  });
});

// ── quality: marker dynamic slot replacement ────────────────────

describe('marker dynamic slot replacement', () => {
  it('overrides charDescription marker via dynamicSlots', () => {
    const input = xiajinInput();
    const plan = renderPromptPlan({
      ...input,
      dynamicSlots: { charDescription: 'Custom char description' },
    });

    // Find the charDescription active node
    const charDescNode = plan.activeNodes.find(
      (n) => n.node.identifier === 'charDescription',
    );
    expect(charDescNode).toBeDefined();

    // Find the corresponding message
    const charDescMsg = plan.messages.find((m) =>
      m.sourceNodeIds.includes('charDescription'),
    );
    expect(charDescMsg).toBeDefined();
    expect(charDescMsg!.content).toBe('Custom char description');
  });

  it('empty marker produces no message when no slot is provided', () => {
    const input = xiajinInput();
    const plan = renderPromptPlan(input);

    // charDescription has empty static content — after rendering and
    // empty-content filtering it is absent from messages.
    const charDescMsg = plan.messages.find((m) =>
      m.sourceNodeIds.includes('charDescription'),
    );
    expect(charDescMsg).toBeUndefined();

    // But the active node is still present in activeNodes.
    const charDescActive = plan.activeNodes.find(
      (n) => n.node.identifier === 'charDescription',
    );
    expect(charDescActive).toBeDefined();
    expect(charDescActive!.node.marker).toBe(true);
  });

  it('overrides worldInfoBefore marker via dynamicSlots', () => {
    const input = xiajinInput();
    const plan = renderPromptPlan({
      ...input,
      dynamicSlots: { worldInfoBefore: 'Extra world info' },
    });

    const worldInfoMsg = plan.messages.find((m) =>
      m.sourceNodeIds.includes('worldInfoBefore'),
    );
    expect(worldInfoMsg).toBeDefined();
    expect(worldInfoMsg!.content).toBe('Extra world info');
  });
});

// ── quality: role normalize model → assistant ───────────────────

describe('role normalize model → assistant', () => {
  it('model role is normalized to assistant in messages', () => {
    // Build a synthetic preset with a model-role node
    const raw = {
      prompts: [
        {
          identifier: 'sys',
          name: 'System prompt',
          role: 'system' as const,
          content: 'You are an assistant.',
          enabled: true,
        },
        {
          identifier: 'mod',
          name: 'Model response',
          role: 'model' as const,
          content: 'Model says hello.',
          enabled: true,
          injection_position: 1,
        },
      ],
      prompt_order: [
        {
          character_id: 100001,
          order: [
            { identifier: 'sys', enabled: true },
            { identifier: 'mod', enabled: true },
          ],
        },
      ],
    };
    const bundle = parsePreset(raw, { sourcePath: 'synthetic.json' });
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
      characterId: 100001,
    });

    const plan = renderPromptPlan({ bundle, profile });

    // Find the model-role message
    const modelMsg = plan.messages.find((m) =>
      m.sourceNodeIds.includes('mod'),
    );
    expect(modelMsg).toBeDefined();
    expect(modelMsg!.role).toBe('assistant');
    expect(modelMsg!.content).toBe('Model says hello.');
  });
});

// ── quality: empty renderedContent filtered from messages ───────

describe('empty renderedContent filtering', () => {
  it('nodes with empty renderedContent are excluded from messages but kept in activeNodes', () => {
    // A node whose macros all resolve to empty (e.g. pure comment + setvar)
    const raw = {
      prompts: [
        {
          identifier: 'pre',
          name: 'Pre',
          role: 'system' as const,
          content: 'Hello world',
          enabled: true,
        },
        {
          identifier: 'empty',
          name: 'Empty node',
          role: 'system' as const,
          content: '{{setvar::x::1}}{{// comment}}{{trim}}',
          enabled: true,
        },
        {
          identifier: 'post',
          name: 'Post',
          role: 'user' as const,
          content: 'After empty',
          enabled: true,
        },
      ],
      prompt_order: [
        {
          character_id: 100001,
          order: [
            { identifier: 'pre', enabled: true },
            { identifier: 'empty', enabled: true },
            { identifier: 'post', enabled: true },
          ],
        },
      ],
    };
    const bundle = parsePreset(raw, { sourcePath: 'empty-test.json' });
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
      characterId: 100001,
    });

    const plan = renderPromptPlan({ bundle, profile });

    // activeNodes has all 3
    expect(plan.activeNodes).toHaveLength(3);

    // The empty content node is in activeNodes
    const emptyActive = plan.activeNodes.find(
      (n) => n.node.identifier === 'empty',
    );
    expect(emptyActive).toBeDefined();

    // messages has only 2 (pre and post)
    expect(plan.messages).toHaveLength(2);
    const messageIds = plan.messages.flatMap((m) => m.sourceNodeIds);
    expect(messageIds).toContain('pre');
    expect(messageIds).toContain('post');
    expect(messageIds).not.toContain('empty');
  });
});

// ── in-chat history insertion ───────────────────────────────────

describe('renderPromptPlan in-chat history insertion', () => {
  it('places chat history at the chatHistory marker when history is provided', () => {
    const raw = {
      prompts: [
        {
          identifier: 'pre',
          name: 'Before history',
          role: 'user' as const,
          content: 'before history',
          enabled: true,
        },
        {
          identifier: 'chatHistory',
          name: 'Chat History',
          role: 'user' as const,
          content: '',
          marker: true,
          enabled: true,
        },
        {
          identifier: 'post',
          name: 'After history',
          role: 'user' as const,
          content: 'after history',
          enabled: true,
        },
      ],
      prompt_order: [
        {
          character_id: 100001,
          order: [
            { identifier: 'pre', enabled: true },
            { identifier: 'chatHistory', enabled: true },
            { identifier: 'post', enabled: true },
          ],
        },
      ],
    };
    const bundle = parsePreset(raw, { sourcePath: 'chat-history-anchor.json' });
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
      characterId: 100001,
    });

    const plan = renderPromptPlan({
      bundle,
      profile,
      historyMessages: [
        { role: 'assistant', content: 'first message', sourceNodeIds: ['history:first'], slot: 'relative' },
        { role: 'user', content: 'latest user', sourceNodeIds: ['history:user'], slot: 'relative' },
      ],
    });

    expect(plan.messages.map((m) => m.content)).toEqual([
      'before history',
      'first message',
      'latest user',
      'after history',
    ]);
    expect(plan.activeNodes.map((n) => n.node.identifier)).toContain('chatHistory');
  });

  it('appends chat history after relative prompts when no chatHistory marker exists', () => {
    const raw = {
      prompts: [
        {
          identifier: 'pre',
          name: 'Before history',
          role: 'user' as const,
          content: 'before history',
          enabled: true,
        },
        {
          identifier: 'post',
          name: 'After history',
          role: 'user' as const,
          content: 'after history',
          enabled: true,
        },
      ],
      prompt_order: [
        {
          character_id: 100001,
          order: [
            { identifier: 'pre', enabled: true },
            { identifier: 'post', enabled: true },
          ],
        },
      ],
    };
    const bundle = parsePreset(raw, { sourcePath: 'no-chat-history-anchor.json' });
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
      characterId: 100001,
    });

    const plan = renderPromptPlan({
      bundle,
      profile,
      historyMessages: [
        { role: 'assistant', content: 'first message', sourceNodeIds: ['history:first'], slot: 'relative' },
        { role: 'user', content: 'latest user', sourceNodeIds: ['history:user'], slot: 'relative' },
      ],
    });

    expect(plan.messages.map((m) => m.content)).toEqual([
      'before history',
      'after history',
      'first message',
      'latest user',
    ]);
  });

  it('places in-chat insertions inside the history block at the chatHistory marker', () => {
    const raw = {
      prompts: [
        {
          identifier: 'pre',
          name: 'Before history',
          role: 'user' as const,
          content: 'before history',
          enabled: true,
        },
        {
          identifier: 'chatHistory',
          name: 'Chat History',
          role: 'user' as const,
          content: '',
          marker: true,
          enabled: true,
        },
        {
          identifier: 'style',
          name: 'In-chat style',
          role: 'system' as const,
          content: 'inserted style',
          enabled: true,
          injection_position: 1,
          injection_depth: 1,
          injection_order: 5,
        },
        {
          identifier: 'post',
          name: 'After history',
          role: 'user' as const,
          content: 'after history',
          enabled: true,
        },
      ],
      prompt_order: [
        {
          character_id: 100001,
          order: [
            { identifier: 'pre', enabled: true },
            { identifier: 'chatHistory', enabled: true },
            { identifier: 'style', enabled: true },
            { identifier: 'post', enabled: true },
          ],
        },
      ],
    };
    const bundle = parsePreset(raw, { sourcePath: 'chat-history-in-chat.json' });
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
      characterId: 100001,
    });

    const plan = renderPromptPlan({
      bundle,
      profile,
      historyMessages: [
        { role: 'assistant', content: 'first message', sourceNodeIds: ['history:first'], slot: 'relative' },
        { role: 'user', content: 'latest user', sourceNodeIds: ['history:user'], slot: 'relative' },
      ],
    });

    expect(plan.messages.map((m) => m.content)).toEqual([
      'before history',
      'first message',
      'inserted style',
      'latest user',
      'after history',
    ]);
    expect(plan.trace.inChatInsertions).toMatchObject([
      {
        sourceNodeIds: ['style'],
        depth: 1,
        order: 5,
        role: 'system',
        insertIndex: 1,
      },
    ]);
  });

  it('normalizes dynamic slot line endings in payload messages while preserving raw dynamicSlots', () => {
    const raw = {
      prompts: [
        {
          identifier: 'charDescription',
          name: 'Char Description',
          role: 'user' as const,
          content: '',
          marker: true,
          enabled: true,
        },
      ],
      prompt_order: [
        {
          character_id: 100001,
          order: [{ identifier: 'charDescription', enabled: true }],
        },
      ],
    };
    const bundle = parsePreset(raw, { sourcePath: 'line-ending-slot.json' });
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
      characterId: 100001,
    });

    const rawSlot = 'line one\r\nline two\rline three';
    const plan = renderPromptPlan({
      bundle,
      profile,
      dynamicSlots: { charDescription: rawSlot },
    });

    expect(plan.messages[0]!.content).toBe('line one\nline two\nline three');
    expect(plan.dynamicSlots.charDescription).toBe(rawSlot);
  });

  it('inserts 双人成行 active in-chat prompt at depth 2 when history is provided', () => {
    const raw = readSamplePreset('duoren');
    const bundle = parsePreset(raw, { sourcePath: sampleFiles.duoren });
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
      characterId: 100001,
    });
    const historyMessages = [
      { role: 'user' as const, content: 'history 1', sourceNodeIds: [], slot: 'relative' as const },
      { role: 'assistant' as const, content: 'history 2', sourceNodeIds: [], slot: 'relative' as const },
      { role: 'user' as const, content: 'history 3', sourceNodeIds: [], slot: 'relative' as const },
    ];

    const plan = renderPromptPlan({
      bundle,
      profile,
      runtimeState: createDefaultRuntimeState(),
      dynamicSlots: {},
      historyMessages: [...historyMessages],
      generationType: 'normal',
    });

    const inChatMessages = plan.messages.filter((m) => m.slot === 'in-chat');
    expect(inChatMessages).toHaveLength(1);
    expect(inChatMessages[0]!.role).toBe('system');
    expect(inChatMessages[0]!.content).toContain('<style>');
    expect(plan.trace.inChatInsertions).toHaveLength(1);
    expect(plan.trace.inChatInsertions[0]).toMatchObject({
      depth: 2,
      order: 100,
      role: 'system',
      insertIndex: 1,
    });

    // The in-chat insertion appears before 'history 2' (the assistant message)
    const historyIndex = plan.messages.findIndex((m) => m.content === 'history 2');
    const insertionIndex = plan.messages.findIndex((m) => m.slot === 'in-chat');
    expect(insertionIndex).toBeLessThan(historyIndex);
  });

  it('preserves current flat behavior when historyMessages is omitted', () => {
    const raw = readSamplePreset('duoren');
    const bundle = parsePreset(raw, { sourcePath: sampleFiles.duoren });
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
      characterId: 100001,
    });

    const plan = renderPromptPlan({
      bundle,
      profile,
      runtimeState: createDefaultRuntimeState(),
      dynamicSlots: {},
      generationType: 'normal',
    });

    expect(plan.messages.filter((m) => m.slot === 'in-chat')).toHaveLength(1);
    expect(plan.trace.inChatInsertions).toHaveLength(0);
  });
});
