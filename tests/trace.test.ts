import { describe, expect, it } from 'vitest';
import { createDefaultRuntimeState } from '../src/macro.js';
import { parsePreset } from '../src/parser.js';
import { selectPromptOrderProfile } from '../src/profile.js';
import { renderPromptPlan } from '../src/render.js';
import {
  createTraceArtifact,
  serializeTraceArtifact,
  summarizeTrace,
} from '../src/trace.js';
import { readSamplePreset, sampleFiles } from './fixtures.js';
import type { WorldInfoEntry } from '../src/types.js';

function renderXiajinPlan() {
  const bundle = parsePreset(readSamplePreset('xiajin'), {
    sourcePath: sampleFiles.xiajin,
  });
  const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
    characterId: 100001,
  });
  return renderPromptPlan({
    bundle,
    profile,
    runtimeState: createDefaultRuntimeState({
      latestUserMessage: '请扩写这一幕。',
      charName: 'Haruki',
      userName: 'User',
    }),
    dynamicSlots: {},
    generationType: 'normal',
  });
}

describe('createTraceArtifact', () => {
  it('exports a stable trace artifact for 夏瑾', () => {
    const plan = renderXiajinPlan();
    const artifact = createTraceArtifact(plan);

    expect(artifact.version).toBe(1);
    expect(artifact.meta.profileId).toBe(100001);
    expect(artifact.summary.activeNodeCount).toBe(32);
    expect(artifact.summary.messageCount).toBe(21);
    expect(artifact.summary.macroEventCount).toBe(plan.trace.macroTrace.length);
    expect(artifact.summary.setvarCount).toBeGreaterThan(0);
    expect(artifact.summary.getvarCount).toBeGreaterThan(0);
    expect(artifact.summary.regexScriptCount).toBe(9);
    expect(artifact.summary.enabledRegexScriptCount).toBe(8);
    expect(artifact.regexScripts).toHaveLength(9);
    expect(artifact.regexScripts[0]!.name).toBe('【云瑾】包裹最新指示');
    // World Info: zero counts when no worldInfo input is provided
    expect(artifact.summary.worldInfoActivatedCount).toBe(0);
    expect(artifact.summary.worldInfoSkippedCount).toBe(0);
    expect(artifact.summary.worldInfoUsedTokens).toBe(0);
    expect(artifact.worldInfo.activatedEntryIds).toHaveLength(0);
    expect(artifact.worldInfo.skippedEntryIds).toHaveLength(0);
    expect(artifact.worldInfo.events).toHaveLength(0);
    expect(artifact.worldInfo.routing).toHaveLength(0);
    expect(artifact.worldInfo.usedTokens).toBe(0);
    expect(artifact.activeNodeOrder).toHaveLength(32);
    expect(
      artifact.activeNodeOrder.slice(0, 5).map((node) => node.name),
    ).toEqual([
      '🛡️ 变量（别动）',
      '📘 字数设置（随意更改）',
      '🛡️最大推理强度',
      '📙长思考',
      '🛡️系统提示',
    ]);
  });

  it('captures the tail of the active node order', () => {
    const artifact = createTraceArtifact(renderXiajinPlan());

    expect(
      artifact.activeNodeOrder.slice(-5).map((node) => node.name),
    ).toEqual([
      '🧊抗机器人',
      '⚙️人称',
      '🛡️准则结束',
      '📘格式姬（无格式卡不用开）',
      '📘更强的穿甲',
    ]);
  });

  it('serializes with a trailing newline and parses back', () => {
    const artifact = createTraceArtifact(renderXiajinPlan());
    const serialized = serializeTraceArtifact(artifact);

    expect(serialized.endsWith('\n')).toBe(true);
    const parsed = JSON.parse(serialized) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      version: 1,
      meta: { profileId: 100001 },
    });
  });
});

describe('summarizeTrace', () => {
  it('summarizes macro and in-chat counts', () => {
    const plan = renderXiajinPlan();
    const summary = summarizeTrace(plan);

    expect(summary.activeNodeCount).toBe(32);
    expect(summary.inChatMessageCount).toBe(0);
    expect(summary.setvarCount).toBe(
      plan.trace.macroTrace.filter((event) => event.operation === 'setvar')
        .length,
    );
    expect(summary.getvarCount).toBe(
      plan.trace.macroTrace.filter((event) => event.operation === 'getvar')
        .length,
    );
  });
});

describe('TraceArtifact with World Info', () => {
  it('summary and artifact include world info counts when worldInfo is provided', () => {
    const plan = renderPromptPlan({
      ...xiajinBase(),
      runtimeState: createDefaultRuntimeState({
        latestUserMessage: 'Tell me about Eldoria',
        charName: 'Seraphina',
        userName: 'User',
      }),
      historyMessages: [
        { role: 'user' as const, content: 'Tell me about Eldoria', sourceNodeIds: [], slot: 'relative' as const },
      ],
      worldInfo: {
        settings: { scanDepth: 1, tokenBudget: 4000 },
        entries: [
          {
            id: 'wi-town',
            source: 'test',
            title: 'Eldoria town',
            enabled: true,
            keys: ['Eldoria'],
            secondaryKeys: [],
            selectiveLogic: 'none',
            caseSensitive: false,
            matchWholeWords: true,
            constant: false,
            probability: 100,
            order: 100,
            position: 'before-char-defs',
            depth: 4,
            role: 'system',
            content: 'Eldoria is the capital city.',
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

    const summary = summarizeTrace(plan);
    expect(summary.worldInfoActivatedCount).toBe(1);
    expect(summary.worldInfoSkippedCount).toBe(0);
    expect(summary.worldInfoUsedTokens).toBeGreaterThan(0);

    const artifact = createTraceArtifact(plan);
    expect(artifact.worldInfo.activatedEntryIds).toContain('wi-town');
    expect(artifact.worldInfo.events).toHaveLength(1);
    expect(artifact.worldInfo.routing).toHaveLength(1);
    expect(artifact.worldInfo.routing[0]!.entryId).toBe('wi-town');
  });

  it('serialized artifact includes worldInfo key', () => {
    const plan = renderXiajinPlan();
    const artifact = createTraceArtifact(plan);
    const serialized = serializeTraceArtifact(artifact);
    const parsed = JSON.parse(serialized) as Record<string, unknown>;
    expect(parsed).toHaveProperty('worldInfo');
  });
});

/** Shared base rendering input for 夏瑾 (no worldInfo). */
function xiajinBase() {
  const bundle = parsePreset(readSamplePreset('xiajin'), {
    sourcePath: sampleFiles.xiajin,
  });
  const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
    characterId: 100001,
  });
  return { bundle, profile };
}
