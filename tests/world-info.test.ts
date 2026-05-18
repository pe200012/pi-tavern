import { describe, expect, it } from 'vitest';
import type { NormalizedRole, PromptMessage, WorldInfoEntry } from '../src/types.js';
import { characterBookToWorldInfoEntries, readCharacterCardPng } from '../src/character-card.js';
import {
  buildWorldInfoScanBuffer,
  DEFAULT_WORLD_INFO_SETTINGS,
  isRegexKey,
  matchWorldInfoEntry,
  matchWorldInfoKey,
  normalizeWorldInfoSettings,
} from '../src/world-info.js';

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
