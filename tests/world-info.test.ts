import { describe, expect, it } from 'vitest';
import type { NormalizedRole, PromptMessage, RuntimeState, WorldInfoEntry } from '../src/types.js';
import { characterBookToWorldInfoEntries, readCharacterCardPng } from '../src/character-card.js';
import {
  activateWorldInfo,
  buildWorldInfoScanBuffer,
  createEmptyWorldInfoTrace,
  DEFAULT_WORLD_INFO_SETTINGS,
  isRegexKey,
  matchWorldInfoEntry,
  matchWorldInfoKey,
  normalizeWorldInfoSettings,
  routeWorldInfoEntries,
  stableProbabilityRoll,
} from '../src/world-info.js';
import { approximateTokenCount } from '../src/budget.js';

// ── helpers ────────────────────────────────────────────────────

function entry(overrides: Partial<WorldInfoEntry> = {}): WorldInfoEntry {
  return {
    id: overrides.id ?? 'test:entry',
    source: overrides.source ?? 'test',
    title: overrides.title ?? 'test',
    enabled: overrides.enabled ?? true,
    keys: overrides.keys ?? [],
    secondaryKeys: overrides.secondaryKeys ?? [],
    selectiveLogic: overrides.selectiveLogic ?? 'none',
    caseSensitive: overrides.caseSensitive ?? false,
    matchWholeWords: overrides.matchWholeWords ?? true,
    constant: overrides.constant ?? false,
    probability: overrides.probability ?? 100,
    order: overrides.order ?? 100,
    position: overrides.position ?? 'before-char-defs',
    depth: overrides.depth ?? 4,
    role: overrides.role ?? 'system',
    outletName: overrides.outletName,
    content: overrides.content ?? '',
    preventRecursion: overrides.preventRecursion ?? false,
    nonRecursable: overrides.nonRecursable ?? false,
    delayUntilRecursion: overrides.delayUntilRecursion ?? false,
    recursionLevel: overrides.recursionLevel ?? 0,
    timedEffect: overrides.timedEffect ?? {
      stickyMessages: 0,
      cooldownMessages: 0,
      delayMessages: 0,
    },
  };
}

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

function seraphinaEntries(): WorldInfoEntry[] {
  const card = readCharacterCardPng('default_Seraphina.png');
  return characterBookToWorldInfoEntries({
    card,
    sourcePath: 'default_Seraphina.png',
  });
}

// ── normalizeWorldInfoSettings ─────────────────────────────────

describe('normalizeWorldInfoSettings', () => {
  it('returns defaults when no settings are provided', () => {
    expect(normalizeWorldInfoSettings()).toEqual(DEFAULT_WORLD_INFO_SETTINGS);
  });

  it('merges partial overrides', () => {
    const result = normalizeWorldInfoSettings({ scanDepth: 5 });
    expect(result.scanDepth).toBe(5);
    // other fields remain defaults
    expect(result.includeNames).toBe(DEFAULT_WORLD_INFO_SETTINGS.includeNames);
  });
});

// ── buildWorldInfoScanBuffer ───────────────────────────────────

describe('buildWorldInfoScanBuffer', () => {
  const settings = DEFAULT_WORLD_INFO_SETTINGS;
  const userName = 'User';
  const charName = 'Assistant';

  it('scans last N messages', () => {
    const history = [
      msg('user', 'msg1'),
      msg('assistant', 'msg2'),
      msg('user', 'msg3'),
      msg('assistant', 'msg4'),
    ];
    const result = buildWorldInfoScanBuffer({
      historyMessages: history,
      settings: { ...settings, scanDepth: 2 },
      userName,
      charName,
    });
    expect(result.scannedMessageCount).toBe(2);
    expect(result.text).toContain('msg3');
    expect(result.text).toContain('msg4');
    expect(result.text).not.toContain('msg1');
  });

  it('includeNames prefixes user/assistant/system names', () => {
    const history = [msg('user', 'hello'), msg('assistant', 'hi there')];
    const result = buildWorldInfoScanBuffer({
      historyMessages: history,
      settings: { ...settings, scanDepth: 2, includeNames: true },
      userName: 'Alice',
      charName: 'Bob',
    });
    expect(result.text).toBe('Alice: hello\nBob: hi there');
  });

  it('includeNames=false omits name prefixes', () => {
    const history = [msg('user', 'hello')];
    const result = buildWorldInfoScanBuffer({
      historyMessages: history,
      settings: { ...settings, scanDepth: 1, includeNames: false },
      userName: 'Alice',
      charName: 'Bob',
    });
    expect(result.text).toBe('hello');
  });

  it('scanDepth=0 scans only extraScanText', () => {
    const history = [msg('user', 'should not appear')];
    const result = buildWorldInfoScanBuffer({
      historyMessages: history,
      settings: { ...settings, scanDepth: 0 },
      userName,
      charName,
      extraScanText: ['extra1', 'extra2'],
    });
    expect(result.scannedMessageCount).toBe(0);
    expect(result.text).not.toContain('should not appear');
    expect(result.text).toBe('extra1\nextra2');
  });

  it('handles empty history gracefully', () => {
    const result = buildWorldInfoScanBuffer({
      historyMessages: [],
      settings,
      userName,
      charName,
    });
    expect(result.scannedMessageCount).toBe(0);
    expect(result.text).toBe('');
  });

  it('prefixes system role as "System"', () => {
    const history = [msg('system', 'system note  ')];
    const result = buildWorldInfoScanBuffer({
      historyMessages: history,
      settings: { ...settings, scanDepth: 1, includeNames: true },
      userName: 'U',
      charName: 'C',
    });
    expect(result.text).toBe('System: system note  ');
  });
});

// ── isRegexKey ─────────────────────────────────────────────────

describe('isRegexKey', () => {
  it('returns true for slash regex form', () => {
    expect(isRegexKey('/hello/i')).toBe(true);
  });

  it('returns true for flags-less regex', () => {
    expect(isRegexKey('/hello/')).toBe(true);
  });

  it('returns false for plain strings', () => {
    expect(isRegexKey('hello')).toBe(false);
  });

  it('returns false for a single slash', () => {
    expect(isRegexKey('/')).toBe(false);
  });

  it('returns false for empty key', () => {
    expect(isRegexKey('')).toBe(false);
  });
});

// ── matchWorldInfoKey ──────────────────────────────────────────

describe('matchWorldInfoKey', () => {
  const text = 'The quick brown fox jumps over the lazy dog.';

  it('matches case-insensitively by default', () => {
    const result = matchWorldInfoKey({
      key: 'BROWN',
      text,
      caseSensitive: false,
      matchWholeWords: true,
    });
    expect(result.matched).toBe(true);
    expect(result.kind).toBe('plain');
  });

  it('case-sensitive requires exact case', () => {
    const matched = matchWorldInfoKey({
      key: 'BROWN',
      text,
      caseSensitive: true,
      matchWholeWords: true,
    });
    expect(matched.matched).toBe(false);

    const exact = matchWorldInfoKey({
      key: 'brown',
      text,
      caseSensitive: true,
      matchWholeWords: true,
    });
    expect(exact.matched).toBe(true);
  });

  it('whole-word avoids substring activation', () => {
    const result = matchWorldInfoKey({
      key: 'ox',
      text,
      caseSensitive: false,
      matchWholeWords: true,
    });
    expect(result.matched).toBe(false);

    // But "fox" as a whole word should match
    const fox = matchWorldInfoKey({
      key: 'fox',
      text,
      caseSensitive: false,
      matchWholeWords: true,
    });
    expect(fox.matched).toBe(true);
  });

  it('whole-word=false allows substring matching', () => {
    const result = matchWorldInfoKey({
      key: 'ox',
      text,
      caseSensitive: false,
      matchWholeWords: false,
    });
    expect(result.matched).toBe(true);
  });

  it('slash regex key activates', () => {
    const result = matchWorldInfoKey({
      key: '/ru+fus/i',
      text: 'Ruuufus is a thing',
      caseSensitive: false,
      matchWholeWords: true,
    });
    expect(result.matched).toBe(true);
    expect(result.kind).toBe('regex');
  });

  it('invalid regex returns unmatched', () => {
    const result = matchWorldInfoKey({
      key: '/[invalid/i',
      text: 'anything',
      caseSensitive: false,
      matchWholeWords: true,
    });
    expect(result.matched).toBe(false);
    expect(result.kind).toBe('regex');
  });

  it('matches non-ASCII word boundaries with unicode flag', () => {
    const result = matchWorldInfoKey({
      key: 'étoile',
      text: "L'étoile brille",
      caseSensitive: false,
      matchWholeWords: true,
    });
    expect(result.matched).toBe(true);
  });
});

// ── matchWorldInfoEntry ────────────────────────────────────────

describe('matchWorldInfoEntry', () => {
  const settings = DEFAULT_WORLD_INFO_SETTINGS;

  it('disabled entry returns skipReason disabled', () => {
    const result = matchWorldInfoEntry({
      entry: entry({ enabled: false, keys: ['test'] }),
      scanText: 'test',
      settings,
    });
    expect(result.matched).toBe(false);
    expect(result.skipReason).toBe('disabled');
  });

  it('constant entry activates without keys', () => {
    const result = matchWorldInfoEntry({
      entry: entry({ constant: true, keys: [] }),
      scanText: 'anything',
      settings,
    });
    expect(result.matched).toBe(true);
    expect(result.reason).toBe('constant');
  });

  it('empty primary keys on non-constant returns no-primary-match', () => {
    const result = matchWorldInfoEntry({
      entry: entry({ constant: false, keys: [] }),
      scanText: 'anything',
      settings,
    });
    expect(result.matched).toBe(false);
    expect(result.skipReason).toBe('no-primary-match');
  });

  it('primary key match activates', () => {
    const result = matchWorldInfoEntry({
      entry: entry({
        keys: ['eldoria'],
        content: 'Eldoria lore',
      }),
      scanText: 'We entered Eldoria yesterday.',
      settings,
    });
    expect(result.matched).toBe(true);
    expect(result.reason).toBe('primary-key');
    expect(result.matchedKeys).toEqual(['eldoria']);
  });

  it('regex key match records reason regex-key', () => {
    const result = matchWorldInfoEntry({
      entry: entry({
        keys: ['/\\beldor\\w+/i'],
      }),
      scanText: 'We entered Eldoria yesterday.',
      settings,
    });
    expect(result.matched).toBe(true);
    expect(result.reason).toBe('regex-key');
  });

  it('entry caseSensitive overrides settings', () => {
    const entryCase = entry({
      keys: ['Eldoria'],
      caseSensitive: true,
    });
    const resultUpper = matchWorldInfoEntry({
      entry: entryCase,
      scanText: 'ELDORIA is here',
      settings, // settings.caseSensitive = false
    });
    expect(resultUpper.matched).toBe(false);

    const resultExact = matchWorldInfoEntry({
      entry: entryCase,
      scanText: 'Eldoria is here',
      settings,
    });
    expect(resultExact.matched).toBe(true);
  });

  // ── secondary filters ───────────────────────────────────────
  it('and-any: passes when at least one secondary key matches', () => {
    const e = entry({
      keys: ['forest'],
      secondaryKeys: ['elf', 'dwarf'],
      selectiveLogic: 'and-any',
    });
    // secondaryKeys: elf matches, dwarf doesn't
    const result = matchWorldInfoEntry({
      entry: e,
      scanText: 'The forest elf walked by.',
      settings,
    });
    expect(result.matched).toBe(true);
  });

  it('and-any: fails when no secondary key matches', () => {
    const e = entry({
      keys: ['forest'],
      secondaryKeys: ['elf', 'dwarf'],
      selectiveLogic: 'and-any',
    });
    const result = matchWorldInfoEntry({
      entry: e,
      scanText: 'The forest was quiet.',
      settings,
    });
    expect(result.matched).toBe(false);
    expect(result.skipReason).toBe('secondary-filter');
  });

  it('and-all: passes when all secondary keys match', () => {
    const e = entry({
      keys: ['forest'],
      secondaryKeys: ['elf', 'magic'],
      selectiveLogic: 'and-all',
    });
    const result = matchWorldInfoEntry({
      entry: e,
      scanText: 'The forest elf used magic.',
      settings,
    });
    expect(result.matched).toBe(true);
  });

  it('and-all: fails when not all secondary keys match', () => {
    const e = entry({
      keys: ['forest'],
      secondaryKeys: ['elf', 'dwarf'],
      selectiveLogic: 'and-all',
    });
    const result = matchWorldInfoEntry({
      entry: e,
      scanText: 'The forest elf was alone.',
      settings,
    });
    expect(result.matched).toBe(false);
    expect(result.skipReason).toBe('secondary-filter');
  });

  it('not-any: passes when zero secondary keys match', () => {
    const e = entry({
      keys: ['forest'],
      secondaryKeys: ['dragon', 'troll'],
      selectiveLogic: 'not-any',
    });
    const result = matchWorldInfoEntry({
      entry: e,
      scanText: 'The forest elf walked by.',
      settings,
    });
    expect(result.matched).toBe(true);
  });

  it('not-any: fails when any secondary key matches', () => {
    const e = entry({
      keys: ['forest'],
      secondaryKeys: ['elf', 'dwarf'],
      selectiveLogic: 'not-any',
    });
    const result = matchWorldInfoEntry({
      entry: e,
      scanText: 'The forest elf walked by.',
      settings,
    });
    expect(result.matched).toBe(false);
    expect(result.skipReason).toBe('secondary-filter');
  });

  it('not-all: passes when less than all secondary keys match', () => {
    const e = entry({
      keys: ['forest'],
      secondaryKeys: ['elf', 'dwarf', 'dragon'],
      selectiveLogic: 'not-all',
    });
    // Only elf matches — less than all 3
    const result = matchWorldInfoEntry({
      entry: e,
      scanText: 'The forest elf walked by.',
      settings,
    });
    expect(result.matched).toBe(true);
  });

  it('not-all: fails when all secondary keys match', () => {
    const e = entry({
      keys: ['forest'],
      secondaryKeys: ['elf', 'magic'],
      selectiveLogic: 'not-all',
    });
    const result = matchWorldInfoEntry({
      entry: e,
      scanText: 'The forest elf used magic.',
      settings,
    });
    expect(result.matched).toBe(false);
    expect(result.skipReason).toBe('secondary-filter');
  });

  it('none: secondary keys are ignored', () => {
    const e = entry({
      keys: ['forest'],
      secondaryKeys: ['nonexistent'],
      selectiveLogic: 'none',
    });
    const result = matchWorldInfoEntry({
      entry: e,
      scanText: 'The forest was quiet.',
      settings,
    });
    expect(result.matched).toBe(true);
  });

  // ── Seraphina fixture integration ───────────────────────────

  it('Seraphina eldoria entry activates when scan text mentions Eldoria', () => {
    const entries = seraphinaEntries();
    const eldoria = entries.find((e) => e.title === 'eldoria')!;
    const result = matchWorldInfoEntry({
      entry: eldoria,
      scanText: 'We entered Eldoria yesterday.',
      settings,
    });
    expect(result.matched).toBe(true);
    expect(result.reason).toBe('primary-key');
    expect(result.matchedKeys).toContain('eldoria');
  });

  it('Seraphina shadowfang entry activates when scan text mentions monsters', () => {
    const entries = seraphinaEntries();
    const shadowfang = entries.find((e) => e.title === 'shadowfang')!;
    const result = matchWorldInfoEntry({
      entry: shadowfang,
      scanText: 'Monsters approached from the dark.',
      settings,
    });
    expect(result.matched).toBe(true);
    expect(result.reason).toBe('primary-key');
    // "monsters" key matches "Monsters" text (case-insensitive)
    expect(result.matchedKeys).toContain('monsters');
  });

  it('Seraphina shadowfang entry activates with exact key shadowfang', () => {
    const entries = seraphinaEntries();
    const shadowfang = entries.find((e) => e.title === 'shadowfang')!;
    const result = matchWorldInfoEntry({
      entry: shadowfang,
      scanText: 'A shadowfang lurked nearby.',
      settings,
    });
    expect(result.matched).toBe(true);
    expect(result.matchedKeys).toContain('shadowfang');
  });
});

// ── helpers for activation/routing tests ───────────────────────

function runtimeState(overrides: Partial<RuntimeState> = {}): RuntimeState {
  return {
    variables: { local: {}, global: {}, outlets: {} },
    latestUserMessage: '',
    userName: 'User',
    charName: 'Char',
    seed: 42,
    ...overrides,
  };
}

// ── createEmptyWorldInfoTrace ──────────────────────────────────

describe('createEmptyWorldInfoTrace', () => {
  it('returns zero counts and default settings', () => {
    const trace = createEmptyWorldInfoTrace();
    expect(trace.settings).toEqual(DEFAULT_WORLD_INFO_SETTINGS);
    expect(trace.scannedMessageCount).toBe(0);
    expect(trace.scanBufferLength).toBe(0);
    expect(trace.activatedEntryIds).toEqual([]);
    expect(trace.skippedEntryIds).toEqual([]);
    expect(trace.events).toEqual([]);
    expect(trace.routing).toEqual([]);
    expect(trace.usedTokens).toBe(0);
    expect(trace.remainingTokens).toBe(DEFAULT_WORLD_INFO_SETTINGS.tokenBudget);
  });

  it('honours partial settings override', () => {
    const trace = createEmptyWorldInfoTrace({ tokenBudget: 500 });
    expect(trace.remainingTokens).toBe(500);
    expect(trace.settings.tokenBudget).toBe(500);
    expect(trace.settings.scanDepth).toBe(DEFAULT_WORLD_INFO_SETTINGS.scanDepth);
  });
});

// ── stableProbabilityRoll ─────────────────────────────────────

describe('stableProbabilityRoll', () => {
  it('produces deterministic output for same seed and entryId', () => {
    const a = stableProbabilityRoll(42, 'entry-1');
    const b = stableProbabilityRoll(42, 'entry-1');
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(100);
  });

  it('different seeds produce different rolls', () => {
    const r1 = stableProbabilityRoll(42, 'entry-1');
    const r2 = stableProbabilityRoll(99, 'entry-1');
    // Extremely unlikely to collide; even if they do the test isn't
    // technically flaky because the hash function is deterministic.
    // We document the values so a reviewer can verify they differ.
    expect(r1).not.toBe(r2);
  });

  it('different entry IDs with same seed produce different rolls in general', () => {
    const r1 = stableProbabilityRoll(42, 'entry-a');
    const r2 = stableProbabilityRoll(42, 'entry-b');
    // Same as above — deterministic hash should differ for differing input.
    expect(r1).not.toBe(r2);
  });
});

// ── activateWorldInfo ──────────────────────────────────────────

describe('activateWorldInfo', () => {
  const settings = DEFAULT_WORLD_INFO_SETTINGS;

  it('probability 100 always activates', () => {
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'e1',
          keys: ['test'],
          content: 'activated',
          probability: 100,
        }),
      ],
      historyMessages: [msg('user', 'this is a test')],
      runtimeState: runtimeState(),
    });
    expect(result.trace.activatedEntryIds).toEqual(['e1']);
    expect(result.trace.skippedEntryIds).toEqual([]);
    const ev = result.trace.events.find((e) => e.entryId === 'e1')!;
    expect(ev.activated).toBe(true);
    expect(ev.reason).toBe('primary-key');
  });

  it('probability 0 always skips', () => {
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'e1',
          keys: ['test'],
          content: 'skipped',
          probability: 0,
        }),
      ],
      historyMessages: [msg('user', 'this is a test')],
      runtimeState: runtimeState(),
    });
    expect(result.trace.skippedEntryIds).toEqual(['e1']);
    expect(result.trace.activatedEntryIds).toEqual([]);
    const ev = result.trace.events.find((e) => e.entryId === 'e1')!;
    expect(ev.activated).toBe(false);
    expect(ev.skipReason).toBe('probability');
  });

  it('disabled entry records skip immediately', () => {
    const result = activateWorldInfo({
      entries: [
        entry({ id: 'e1', enabled: false, keys: ['test'], content: 'nope' }),
        entry({ id: 'e2', keys: ['test'], content: 'yep' }),
      ],
      historyMessages: [msg('user', 'test message')],
      runtimeState: runtimeState(),
      settings: { tokenBudget: 1000 },
    });
    expect(result.trace.skippedEntryIds).toContain('e1');
    expect(result.trace.activatedEntryIds).toContain('e2');
    const skipEv = result.trace.events.find((e) => e.entryId === 'e1')!;
    expect(skipEv.skipReason).toBe('disabled');
  });

  it('empty content skips with empty-content', () => {
    const result = activateWorldInfo({
      entries: [
        entry({ id: 'e1', keys: ['test'], content: '' }),
        entry({ id: 'e2', keys: ['test'], content: '   ' }),
      ],
      historyMessages: [msg('user', 'test message')],
      runtimeState: runtimeState(),
    });
    expect(result.trace.skippedEntryIds).toEqual(['e1', 'e2']);
    expect(result.trace.activatedEntryIds).toEqual([]);
    for (const id of ['e1', 'e2']) {
      const ev = result.trace.events.find((e) => e.entryId === id)!;
      expect(ev.skipReason).toBe('empty-content');
    }
  });

  it('outlet entry with no outletName skips with missing-outlet-name', () => {
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'oe',
          keys: ['test'],
          content: 'outlet content',
          position: 'outlet',
          outletName: undefined,
        }),
      ],
      historyMessages: [msg('user', 'test')],
      runtimeState: runtimeState(),
    });
    expect(result.trace.skippedEntryIds).toEqual(['oe']);
    const ev = result.trace.events.find((e) => e.entryId === 'oe')!;
    expect(ev.skipReason).toBe('missing-outlet-name');
  });

  it('outlet entry with blank outletName skips', () => {
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'ob',
          keys: ['test'],
          content: 'outlet',
          position: 'outlet',
          outletName: '  ',
        }),
      ],
      historyMessages: [msg('user', 'test')],
      runtimeState: runtimeState(),
    });
    expect(result.trace.skippedEntryIds).toEqual(['ob']);
    const ev = result.trace.events.find((e) => e.entryId === 'ob')!;
    expect(ev.skipReason).toBe('missing-outlet-name');
  });

  it('constant entries consume budget before keyword entries', () => {
    // constant: 13 chars → ceil(13/4) = 4 tokens, order 50
    // keyword: 12 chars → ceil(12/4) = 3 tokens, order 100
    // budget = 4 → constant activates, keyword budget-exhausted
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'const',
          constant: true,
          keys: [],
          content: 'constant lore',
          order: 50,
        }),
        entry({
          id: 'kw',
          keys: ['test'],
          content: 'keyword lore',
          order: 100,
        }),
      ],
      historyMessages: [msg('user', 'this is a test')],
      runtimeState: runtimeState(),
      settings: { tokenBudget: 4 },
    });
    expect(result.trace.activatedEntryIds).toEqual(['const']);
    expect(result.trace.skippedEntryIds).toContain('kw');
    const kwEv = result.trace.events.find((e) => e.entryId === 'kw')!;
    expect(kwEv.skipReason).toBe('budget-exhausted');
    // budgetAfter should equal budgetBefore (unchanged)
    expect(kwEv.budgetAfter).toBe(kwEv.budgetBefore);
    expect(kwEv.budgetBefore).toBe(0); // all 4 tokens consumed by constant
  });

  it('budget skip records budget-exhausted with unchanged budgetAfter', () => {
    // Two content entries, budget only enough for first
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'a',
          keys: ['test'],
          content: 'AAAA', // 4 chars → 1 token
          order: 10,
        }),
        entry({
          id: 'b',
          keys: ['test'],
          content: 'BBBB', // 4 chars → 1 token
          order: 5,
        }),
      ],
      historyMessages: [msg('user', 'test')],
      runtimeState: runtimeState(),
      settings: { tokenBudget: 1 },
    });
    // Higher order (10) gets priority → activates, budget 0 left
    expect(result.trace.activatedEntryIds).toEqual(['a']);
    expect(result.trace.skippedEntryIds).toContain('b');
    const bEv = result.trace.events.find((e) => e.entryId === 'b')!;
    expect(bEv.skipReason).toBe('budget-exhausted');
    expect(bEv.budgetBefore).toBe(0);
    expect(bEv.budgetAfter).toBe(0);
  });

  it('higher-order keyword entries get budget priority', () => {
    // e-hi: order 200, "high priority" (13 chars → 4 tokens)
    // e-lo: order 100, "low priority" (12 chars → 3 tokens)
    // budget 5 → hi activates (4 used, 1 left), lo gets budget-exhausted (needs 3)
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'e-hi',
          keys: ['test'],
          content: 'high priority',
          order: 200,
        }),
        entry({
          id: 'e-lo',
          keys: ['test'],
          content: 'low priority',
          order: 100,
        }),
      ],
      historyMessages: [msg('user', 'test')],
      runtimeState: runtimeState(),
      settings: { tokenBudget: 5 },
    });
    expect(result.trace.activatedEntryIds).toEqual(['e-hi']);
    expect(result.trace.skippedEntryIds).toContain('e-lo');
    expect(result.trace.remainingTokens).toBe(1);
  });

  it('deterministic probability produces repeatable activation for same seed and entry ID', () => {
    // entry with probability 50, seed 42
    const makeResult = () =>
      activateWorldInfo({
        entries: [
          entry({
            id: 'prob-entry',
            keys: ['test'],
            content: 'probabilistic',
            probability: 50,
          }),
        ],
        historyMessages: [msg('user', 'test')],
        runtimeState: runtimeState({ seed: 42 }),
      });

    const r1 = makeResult();
    const r2 = makeResult();
    expect(r1.trace.activatedEntryIds).toEqual(r2.trace.activatedEntryIds);
    expect(r1.trace.skippedEntryIds).toEqual(r2.trace.skippedEntryIds);
  });

  it('records matched keys for activated entries', () => {
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'mk',
          keys: ['alpha', 'beta'],
          content: 'multi-key content',
        }),
      ],
      historyMessages: [msg('user', 'alpha beta')],
      runtimeState: runtimeState(),
    });
    const ev = result.trace.events.find((e) => e.entryId === 'mk')!;
    expect(ev.matchedKeys).toEqual(['alpha', 'beta']);
  });

  // ── routing tests ──────────────────────────────────────────

  it('routes before/after char defs into worldInfoBefore / worldInfoAfter', () => {
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'before',
          keys: ['test'],
          content: 'before content',
          position: 'before-char-defs',
        }),
        entry({
          id: 'after',
          keys: ['test'],
          content: 'after content',
          position: 'after-char-defs',
        }),
      ],
      historyMessages: [msg('user', 'test')],
      runtimeState: runtimeState(),
    });
    expect(result.dynamicSlots.worldInfoBefore).toContain('before content');
    expect(result.dynamicSlots.worldInfoAfter).toContain('after content');
  });

  it('routes examples and Author\'s Note positions into new dynamic slots', () => {
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'be',
          keys: ['test'],
          content: 'before examples',
          position: 'before-examples',
        }),
        entry({
          id: 'ae',
          keys: ['test'],
          content: 'after examples',
          position: 'after-examples',
        }),
        entry({
          id: 'ant',
          keys: ['test'],
          content: 'author note top',
          position: 'author-note-top',
        }),
        entry({
          id: 'anb',
          keys: ['test'],
          content: 'author note bottom',
          position: 'author-note-bottom',
        }),
      ],
      historyMessages: [msg('user', 'test')],
      runtimeState: runtimeState(),
    });
    expect(result.dynamicSlots.worldInfoExamplesBefore).toContain('before examples');
    expect(result.dynamicSlots.worldInfoExamplesAfter).toContain('after examples');
    expect(result.dynamicSlots.authorNoteTop).toContain('author note top');
    expect(result.dynamicSlots.authorNoteBottom).toContain('author note bottom');
  });

  it('routes in-chat entry into inChatPrompts with role/depth/order and sourceNodeIds', () => {
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'ic',
          keys: ['test'],
          content: 'in-chat content',
          position: 'in-chat',
          role: 'assistant',
          depth: 3,
          order: 10,
        }),
      ],
      historyMessages: [msg('user', 'test')],
      runtimeState: runtimeState(),
    });
    expect(result.inChatPrompts).toHaveLength(1);
    const prompt = result.inChatPrompts[0]!;
    expect(prompt.message.role).toBe('assistant');
    expect(prompt.message.content).toBe('in-chat content');
    expect(prompt.message.sourceNodeIds).toEqual(['world-info:ic']);
    expect(prompt.message.slot).toBe('in-chat');
    expect(prompt.depth).toBe(3);
    expect(prompt.order).toBe(10);
    expect(prompt.role).toBe('assistant');
  });

  it('routes outlet entries into outlets grouped by outlet name with SillyTavern ordering', () => {
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'o1',
          keys: ['test'],
          content: 'first',
          position: 'outlet',
          outletName: 'facts',
          order: 20,
        }),
        entry({
          id: 'o2',
          keys: ['test'],
          content: 'second',
          position: 'outlet',
          outletName: 'facts',
          order: 10,
        }),
        entry({
          id: 'o3',
          keys: ['test'],
          content: 'other',
          position: 'outlet',
          outletName: 'other',
          order: 5,
        }),
      ],
      historyMessages: [msg('user', 'test')],
      runtimeState: runtimeState(),
    });
    // outlet buckets keep SillyTavern sorted iteration order and use single-newline joins.
    expect(result.outlets.facts).toBe('first\nsecond');
    expect(result.outlets.other).toBe('other');
  });

  it('routing trace captures in-chat depth and role', () => {
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'ic2',
          keys: ['test'],
          content: 'chat',
          position: 'in-chat',
          role: 'user',
          depth: 1,
          order: 99,
        }),
      ],
      historyMessages: [msg('user', 'test')],
      runtimeState: runtimeState(),
    });
    const rt = result.trace.routing.find((r) => r.entryId === 'ic2')!;
    expect(rt.position).toBe('in-chat');
    expect(rt.depth).toBe(1);
    expect(rt.role).toBe('user');
    expect(rt.contentLength).toBe(4);
    expect(rt.slot).toBeUndefined();
    expect(rt.outletName).toBeUndefined();
  });

  it('routing trace captures slot names for non-in-chat positions', () => {
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'pos',
          keys: ['test'],
          content: 'pos',
          position: 'before-examples',
        }),
      ],
      historyMessages: [msg('user', 'test')],
      runtimeState: runtimeState(),
    });
    const rt = result.trace.routing.find((r) => r.entryId === 'pos')!;
    expect(rt.slot).toBe('worldInfoExamplesBefore');
    expect(rt.position).toBe('before-examples');
  });

  it('routing trace captures outletName for outlet entries', () => {
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'out',
          keys: ['test'],
          content: 'out',
          position: 'outlet',
          outletName: 'my-outlet',
        }),
      ],
      historyMessages: [msg('user', 'test')],
      runtimeState: runtimeState(),
    });
    const rt = result.trace.routing.find((r) => r.entryId === 'out')!;
    expect(rt.outletName).toBe('my-outlet');
    expect(rt.slot).toBeUndefined();
  });

  it('multiple in-chat entries preserve insertion order', () => {
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'first',
          keys: ['test'],
          content: 'first',
          position: 'in-chat',
          order: 5,
          role: 'system',
          depth: 2,
        }),
        entry({
          id: 'second',
          keys: ['test'],
          content: 'second',
          position: 'in-chat',
          order: 10,
          role: 'assistant',
          depth: 2,
        }),
      ],
      historyMessages: [msg('user', 'test')],
      runtimeState: runtimeState(),
    });
    expect(result.inChatPrompts).toHaveLength(2);
    expect(result.inChatPrompts[0]!.message.content).toBe('first');
    expect(result.inChatPrompts[1]!.message.content).toBe('second');
  });

  it('multiple before-char-defs entries concatenate with SillyTavern prompt order', () => {
    const result = activateWorldInfo({
      entries: [
        entry({
          id: 'b2',
          keys: ['test'],
          content: 'second',
          position: 'before-char-defs',
          order: 20,
        }),
        entry({
          id: 'b1',
          keys: ['test'],
          content: 'first',
          position: 'before-char-defs',
          order: 10,
        }),
      ],
      historyMessages: [msg('user', 'test')],
      runtimeState: runtimeState(),
    });
    expect(result.dynamicSlots.worldInfoBefore).toBe('first\nsecond');
  });

  // ── Seraphina integration ─────────────────────────────────

  it('Seraphina: activates eldoria entry when history mentions Eldoria and routes to worldInfoBefore', () => {
    const entries = seraphinaEntries();
    // Only include the eldoria entry so we know exactly what activates
    const eldoria = entries.find((e) => e.title === 'eldoria')!;
    expect(eldoria).toBeDefined();

    const history = [msg('user', 'We ventured into Eldoria, the capital.')];

    const result = activateWorldInfo({
      entries: [eldoria],
      historyMessages: history,
      runtimeState: runtimeState({
        userName: 'User',
        charName: 'Seraphina',
      }),
      settings: {
        scanDepth: 1,
        includeNames: true,
        tokenBudget: 4000,
      },
    });

    expect(result.trace.activatedEntryIds).toEqual([eldoria.id]);
    expect(result.trace.skippedEntryIds).toEqual([]);

    // Routed to worldInfoBefore (position is before-char-defs)
    expect(result.dynamicSlots.worldInfoBefore).toContain('Eldoria');

    // Trace routing
    const rt = result.trace.routing.find((r) => r.entryId === eldoria.id)!;
    expect(rt.slot).toBe('worldInfoBefore');
    expect(rt.position).toBe('before-char-defs');
  });

  it('Seraphina: no activation when history is unrelated', () => {
    const entries = seraphinaEntries();
    const eldoria = entries.find((e) => e.title === 'eldoria')!;

    const history = [msg('user', 'Nothing interesting happened today.')];

    const result = activateWorldInfo({
      entries: [eldoria],
      historyMessages: history,
      runtimeState: runtimeState({
        userName: 'User',
        charName: 'Seraphina',
      }),
      settings: { scanDepth: 1, tokenBudget: 4000 },
    });

    expect(result.trace.activatedEntryIds).toEqual([]);
    expect(result.trace.skippedEntryIds).toContain(eldoria.id);
  });
});

// ── routeWorldInfoEntries (standalone) ─────────────────────────

describe('routeWorldInfoEntries', () => {
  const settings = DEFAULT_WORLD_INFO_SETTINGS;

  it('groups outlet entries with SillyTavern outlet order', () => {
    const result = routeWorldInfoEntries({
      entries: [
        {
          entry: entry({
            id: 'o-high',
            content: 'high',
            position: 'outlet',
            outletName: 'test',
            order: 200,
          }),
          tokenCount: 5,
        },
        {
          entry: entry({
            id: 'o-low',
            content: 'low',
            position: 'outlet',
            outletName: 'test',
            order: 100,
          }),
          tokenCount: 3,
        },
      ],
      settings,
    });
    expect(result.outlets.test).toBe('high\nlow');
  });

  it('keeps same-order outlet ties stable and reverses same-order in-chat prepend buckets', () => {
    const result = routeWorldInfoEntries({
      entries: [
        {
          entry: entry({
            id: 'out-a',
            content: 'out A',
            position: 'outlet',
            outletName: 'same',
            order: 100,
          }),
          tokenCount: 1,
        },
        {
          entry: entry({
            id: 'out-b',
            content: 'out B',
            position: 'outlet',
            outletName: 'same',
            order: 100,
          }),
          tokenCount: 1,
        },
        {
          entry: entry({
            id: 'chat-a',
            content: 'chat A',
            position: 'in-chat',
            role: 'system',
            order: 100,
          }),
          tokenCount: 1,
        },
        {
          entry: entry({
            id: 'chat-b',
            content: 'chat B',
            position: 'in-chat',
            role: 'system',
            order: 100,
          }),
          tokenCount: 1,
        },
      ],
      settings,
    });

    expect(result.outlets.same).toBe('out A\nout B');
    expect(result.inChatPrompts.map((prompt) => prompt.message.content)).toEqual([
      'chat B',
      'chat A',
    ]);
  });

  it('concatenates multiple before-char-defs entries', () => {
    const result = routeWorldInfoEntries({
      entries: [
        {
          entry: entry({
            id: 'a',
            content: 'A',
            position: 'before-char-defs',
            order: 100,
          }),
          tokenCount: 1,
        },
        {
          entry: entry({
            id: 'b',
            content: 'B',
            position: 'before-char-defs',
            order: 50,
          }),
          tokenCount: 1,
        },
      ],
      settings,
    });
    expect(result.dynamicSlots.worldInfoBefore).toBe('B\nA');
  });

  it('produces routing trace for each entry', () => {
    const result = routeWorldInfoEntries({
      entries: [
        {
          entry: entry({
            id: 'r1',
            content: 'routed',
            position: 'before-char-defs',
          }),
          tokenCount: 2,
        },
      ],
      settings,
    });
    expect(result.routing).toHaveLength(1);
    expect(result.routing[0]!.entryId).toBe('r1');
    expect(result.routing[0]!.position).toBe('before-char-defs');
    expect(result.routing[0]!.slot).toBe('worldInfoBefore');
    expect(result.routing[0]!.contentLength).toBe(6);
  });

  it('empty entries input produces empty result', () => {
    const result = routeWorldInfoEntries({ entries: [], settings });
    expect(result.dynamicSlots).toEqual({});
    expect(result.inChatPrompts).toEqual([]);
    expect(result.outlets).toEqual({});
    expect(result.routing).toEqual([]);
  });
});
