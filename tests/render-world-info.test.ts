import { describe, expect, it } from 'vitest';
import type { PromptMessage, WorldInfoEntry } from '../src/types.js';
import { characterBookToWorldInfoEntries, readCharacterCardPng } from '../src/character-card.js';
import { parsePreset } from '../src/parser.js';
import { selectPromptOrderProfile } from '../src/profile.js';
import { renderPromptPlan } from '../src/render.js';
import { createTraceArtifact, summarizeTrace } from '../src/trace.js';
import { DEFAULT_WORLD_INFO_SETTINGS, routeWorldInfoEntries } from '../src/world-info.js';
import { readSamplePreset, sampleFiles } from './fixtures.js';

// ── helpers ────────────────────────────────────────────────────

function msg(
  role: PromptMessage['role'],
  content: string,
): PromptMessage {
  return {
    role,
    content,
    sourceNodeIds: [`msg:${content.slice(0, 8)}`],
    slot: 'relative',
  };
}

function xiajinInput() {
  const raw = readSamplePreset('xiajin');
  const bundle = parsePreset(raw, { sourcePath: sampleFiles.xiajin });
  const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
    characterId: 100001,
  });
  return { bundle, profile };
}

function seraphinaEntries(): WorldInfoEntry[] {
  const card = readCharacterCardPng('default_Seraphina.png');
  return characterBookToWorldInfoEntries({
    card,
    sourcePath: 'default_Seraphina.png',
  });
}

function testEntry(
  id: string,
  content: string,
  order: number,
  position: WorldInfoEntry['position'] = 'before-char-defs',
): WorldInfoEntry {
  return {
    id,
    source: 'test',
    title: id,
    enabled: true,
    keys: [id],
    secondaryKeys: [],
    selectiveLogic: 'none',
    caseSensitive: false,
    matchWholeWords: true,
    constant: false,
    probability: 100,
    order,
    position,
    depth: 4,
    role: 'system',
    content,
    preventRecursion: false,
    nonRecursable: false,
    delayUntilRecursion: false,
    recursionLevel: 0,
    timedEffect: {
      stickyMessages: 0,
      cooldownMessages: 0,
      delayMessages: 0,
    },
  };
}

// ── Test 1: Seraphina + 夏瑾 before/after slots ────────────────

describe('World Info renderer integration: before/after slots', () => {
  it('routes before-character entries with SillyTavern order and single-newline separators', () => {
    const routed = routeWorldInfoEntries({
      settings: { ...DEFAULT_WORLD_INFO_SETTINGS, scanDepth: 1, tokenBudget: 1024 },
      entries: [
        { entry: testEntry('alpha', 'Alpha', 100), tokenCount: 1 },
        { entry: testEntry('beta', 'Beta', 100), tokenCount: 1 },
        { entry: testEntry('gamma', 'Gamma', 250), tokenCount: 1 },
      ],
    });

    expect(routed.dynamicSlots.worldInfoBefore).toBe('Beta\nAlpha\nGamma');
    expect(routed.routing.map((r) => r.entryId)).toEqual([
      'beta',
      'alpha',
      'gamma',
    ]);
  });

  it('activates Seraphina world info into 夏瑾 worldInfoBefore/worldInfoAfter marker slots', () => {
    const allEntries = seraphinaEntries();
    const eldoria = allEntries.find((e) => e.title === 'eldoria')!;
    const gladeOriginal = allEntries.find((e) => e.title === 'glade')!;

    const gladeAfter: WorldInfoEntry = {
      ...gladeOriginal,
      id: 'character-card:Seraphina:glade-after',
      position: 'after-char-defs',
    };

    const plan = renderPromptPlan({
      ...xiajinInput(),
      runtimeState: { userName: 'User', charName: 'Seraphina' },
      historyMessages: [msg('user', 'We entered Eldoria and found the forest glade.')],
      worldInfo: {
        settings: { scanDepth: 1, tokenBudget: 4000 },
        entries: [eldoria, gladeAfter],
      },
    });

    // Dynamic slots contain activated content
    expect(plan.dynamicSlots.worldInfoBefore).toContain('Eldoria');
    expect(plan.dynamicSlots.worldInfoAfter).toContain('glade');

    // Both entries activated
    expect(plan.trace.worldInfo.activatedEntryIds).toContain(
      'character-card:Seraphina:0',
    );
    expect(plan.trace.worldInfo.activatedEntryIds).toContain(
      'character-card:Seraphina:glade-after',
    );

    // Messages contain the marker-rendered content
    const beforeMsg = plan.messages.find((m) =>
      m.sourceNodeIds.includes('worldInfoBefore'),
    );
    expect(beforeMsg).toBeDefined();
    expect(beforeMsg!.content).toContain('Eldoria');

    const afterMsg = plan.messages.find((m) =>
      m.sourceNodeIds.includes('worldInfoAfter'),
    );
    expect(afterMsg).toBeDefined();
    expect(afterMsg!.content).toContain('glade');
  });
});

// ── Test 2: Caller dynamic slot content is preserved ───────────

describe('World Info renderer integration: caller slot preservation', () => {
  it('preserves caller slot content and appends world info after it', () => {
    const allEntries = seraphinaEntries();
    const eldoria = allEntries.find((e) => e.title === 'eldoria')!;

    const plan = renderPromptPlan({
      ...xiajinInput(),
      dynamicSlots: { worldInfoBefore: 'Manual content' },
      runtimeState: { userName: 'User', charName: 'Seraphina' },
      historyMessages: [msg('user', 'We entered Eldoria.')],
      worldInfo: {
        settings: { scanDepth: 1, tokenBudget: 4000 },
        entries: [eldoria],
      },
    });

    expect(plan.dynamicSlots.worldInfoBefore).toContain('Manual content');
    expect(plan.dynamicSlots.worldInfoBefore).toContain('Eldoria');
    // Manual content comes first, then WI content
    expect(plan.dynamicSlots.worldInfoBefore).toBe(
      'Manual content\n\n' + eldoria.content,
    );
  });
});

// ── Test 3: @D entries integrate with Phase 3 in-chat insertion ─

describe('World Info renderer integration: @D in-chat insertion', () => {
  it('injects world info @D entries into chat history with depth/order trace', () => {
    const historyMessages = [
      msg('user', 'Hello'),
      msg('assistant', 'Hi there, how can I help?'),
      msg('user', 'Tell me about the glade.'),
    ];

    const plan = renderPromptPlan({
      ...xiajinInput(),
      runtimeState: { userName: 'User', charName: 'Seraphina' },
      historyMessages,
      worldInfo: {
        settings: { scanDepth: 1, tokenBudget: 512 },
        entries: [
          {
            id: 'wi-glade',
            source: 'test',
            title: 'glade reminder',
            enabled: true,
            keys: ['glade'],
            secondaryKeys: [],
            selectiveLogic: 'none',
            caseSensitive: false,
            matchWholeWords: true,
            constant: false,
            probability: 100,
            order: 50,
            position: 'in-chat',
            depth: 1,
            role: 'system',
            content: 'WI @D glade reminder',
            preventRecursion: false,
            nonRecursable: false,
            delayUntilRecursion: false,
            recursionLevel: 0,
            timedEffect: {
              stickyMessages: 0,
              cooldownMessages: 0,
              delayMessages: 0,
            },
          },
        ],
      },
    });

    // Find the WI in-chat message
    const wiMessage = plan.messages.find((m) =>
      m.content.includes('WI @D glade reminder'),
    );
    expect(wiMessage).toBeDefined();
    expect(wiMessage!.slot).toBe('in-chat');
    expect(wiMessage!.sourceNodeIds).toContain('world-info:wi-glade');

    // Insertion trace has the world-info source node ID
    const wiInsertion = plan.trace.inChatInsertions.find(
      (ins) => ins.sourceNodeIds.includes('world-info:wi-glade'),
    );
    expect(wiInsertion).toBeDefined();
    expect(wiInsertion!.depth).toBe(1);
    expect(wiInsertion!.role).toBe('system');

    // World Info routing trace records in-chat position
    const wiRouting = plan.trace.worldInfo.routing.find(
      (r) => r.entryId === 'wi-glade',
    );
    expect(wiRouting).toBeDefined();
    expect(wiRouting!.position).toBe('in-chat');
    expect(wiRouting!.depth).toBe(1);
    expect(wiRouting!.role).toBe('system');

    // WI message appears before the latest history message (depth=1)
    const wiIndex = plan.messages.findIndex((m) =>
      m.content.includes('WI @D glade reminder'),
    );
    const lastHistoryIndex = plan.messages.findIndex(
      (m) => m.content === 'Tell me about the glade.',
    );
    expect(wiIndex).toBeLessThan(lastHistoryIndex);
  });
});

// ── Test 4: Outlet entries resolve during macro rendering ───────

describe('World Info renderer integration: outlet resolution', () => {
  it('resolves outlet entries during macro rendering via {{outlet::Name}}', () => {
    // Build a synthetic preset with one active prompt referencing {{outlet::facts}}
    const raw = {
      prompts: [
        {
          identifier: 'sys',
          name: 'System prompt',
          role: 'system' as const,
          content: 'Facts: {{outlet::facts}}',
          enabled: true,
        },
      ],
      prompt_order: [
        {
          character_id: 100001,
          order: [{ identifier: 'sys', enabled: true }],
        },
      ],
    };
    const bundle = parsePreset(raw, { sourcePath: 'outlet-test.json' });
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
      characterId: 100001,
    });

    const plan = renderPromptPlan({
      bundle,
      profile,
      runtimeState: { userName: 'User', charName: 'Seraphina' },
      historyMessages: [msg('user', 'We entered Eldoria.')],
      worldInfo: {
        settings: { scanDepth: 1, tokenBudget: 512 },
        entries: [
          {
            id: 'wi-facts',
            source: 'test',
            title: 'Seraphina facts',
            enabled: true,
            keys: ['Eldoria'],
            secondaryKeys: [],
            selectiveLogic: 'none',
            caseSensitive: false,
            matchWholeWords: true,
            constant: false,
            probability: 100,
            order: 10,
            position: 'outlet',
            role: 'system',
            outletName: 'facts',
            content: 'Seraphina guards Eldoria.',
            depth: 4,
            preventRecursion: false,
            nonRecursable: false,
            delayUntilRecursion: false,
            recursionLevel: 0,
            timedEffect: {
              stickyMessages: 0,
              cooldownMessages: 0,
              delayMessages: 0,
            },
          },
        ],
      },
    });

    // Find the message that contains the resolved outlet content
    const factsMsg = plan.messages.find((m) =>
      m.content.includes('Seraphina guards Eldoria'),
    );
    expect(factsMsg).toBeDefined();
    expect(factsMsg!.sourceNodeIds).toContain('sys');

    // Macro trace has the outlet operation
    const outletTrace = plan.trace.macroTrace.find(
      (t) => t.operation === 'outlet' && t.key === 'facts',
    );
    expect(outletTrace).toBeDefined();
    expect(outletTrace!.renderedText).toContain('Seraphina guards Eldoria');

    // Variables after render has the outlet content
    expect(plan.variablesAfterRender.outlets.facts).toContain(
      'Seraphina guards Eldoria',
    );

    // World Info routing traces the outlet
    const wiRouting = plan.trace.worldInfo.routing.find(
      (r) => r.entryId === 'wi-facts',
    );
    expect(wiRouting).toBeDefined();
    expect(wiRouting!.outletName).toBe('facts');
    expect(wiRouting!.position).toBe('outlet');
  });
});

// ── Test 5: No worldInfo input yields empty trace ───────────────

describe('World Info renderer integration: no worldInfo input', () => {
  it('produces an empty world info trace when worldInfo is omitted', () => {
    const plan = renderPromptPlan({
      ...xiajinInput(),
      runtimeState: { userName: 'User', charName: 'Seraphina' },
    });

    expect(plan.trace.worldInfo.activatedEntryIds).toHaveLength(0);
    expect(plan.trace.worldInfo.skippedEntryIds).toHaveLength(0);
    expect(plan.trace.worldInfo.events).toHaveLength(0);
    expect(plan.trace.worldInfo.routing).toHaveLength(0);
    expect(plan.trace.worldInfo.usedTokens).toBe(0);
  });

  it('trace artifact summary reports zero world info counts', () => {
    const plan = renderPromptPlan({
      ...xiajinInput(),
      runtimeState: { userName: 'User', charName: 'Seraphina' },
    });

    const summary = summarizeTrace(plan);
    expect(summary.worldInfoActivatedCount).toBe(0);
    expect(summary.worldInfoSkippedCount).toBe(0);
    expect(summary.worldInfoUsedTokens).toBe(0);

    const artifact = createTraceArtifact(plan);
    expect(artifact.worldInfo.activatedEntryIds).toHaveLength(0);
    expect(artifact.worldInfo.skippedEntryIds).toHaveLength(0);
    expect(artifact.worldInfo.events).toHaveLength(0);
    expect(artifact.worldInfo.routing).toHaveLength(0);
    expect(artifact.worldInfo.usedTokens).toBe(0);
  });
});
