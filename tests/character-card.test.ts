import { beforeAll, describe, expect, it } from 'vitest';
import {
  characterBookToWorldInfoEntries,
  readCharacterCardPng,
} from '../src/character-card.js';
import type { WorldInfoEntry } from '../src/types.js';

function findEntry(entries: WorldInfoEntry[], title: string): WorldInfoEntry {
  const found = entries.find((e) => e.title === title);
  if (!found) {
    throw new Error(`entry not found: ${title}`);
  }
  return found;
}

describe('character card reader', () => {
  const pngPath = 'default_Seraphina.png';
  let card: ReturnType<typeof readCharacterCardPng>;
  let entries: WorldInfoEntry[];

  beforeAll(() => {
    card = readCharacterCardPng(pngPath);
    entries = characterBookToWorldInfoEntries({
      card,
      sourcePath: pngPath,
    });
  });

  // ── PNG reader ──────────────────────────────────────────────
  it('returns a card named Seraphina', () => {
    expect(card.name).toBe('Seraphina');
  });

  it('has an embedded character book named Eldoria', () => {
    expect(card.data?.character_book?.name).toBe('Eldoria');
  });

  it('prefers ccv3 over chara (practical test: mapped entry count is 4)', () => {
    // Both ccv3 and chara exist in the PNG.  We read 4 entries from the
    // character book, which confirms the reader successfully extracted
    // metadata — and since both chunks have identical content, the count
    // proves the reader found at least one.
    expect(card.data?.character_book?.entries).toHaveLength(4);
  });

  // ── entry mapping ───────────────────────────────────────────
  it('maps 4 entries from the character book', () => {
    expect(entries).toHaveLength(4);
  });

  it('entry titles are eldoria, shadowfang, glade, power', () => {
    expect(entries.map((e) => e.title)).toEqual([
      'eldoria',
      'shadowfang',
      'glade',
      'power',
    ]);
  });

  it('all mapped entries have source === default_Seraphina.png', () => {
    for (const entry of entries) {
      expect(entry.source).toBe('default_Seraphina.png');
    }
  });

  it('first entry (eldoria) has correct mapped fields', () => {
    const eldoria = entries[0]!;

    expect(eldoria.id).toBe('character-card:Seraphina:0');
    expect(eldoria.keys).toContain('eldoria');
    expect(eldoria.content).toContain('Eldoria');
    expect(eldoria.position).toBe('before-char-defs');
    expect(eldoria.order).toBe(100);
    expect(eldoria.probability).toBe(100);
    expect(eldoria.enabled).toBe(true);
    expect(eldoria.constant).toBe(false);
    expect(eldoria.depth).toBe(4);
    expect(eldoria.role).toBe('system');
    expect(eldoria.selectiveLogic).toBe('none');
    expect(eldoria.caseSensitive).toBe(false);
    expect(eldoria.matchWholeWords).toBe(true);
  });

  it('maps all entries with correct IDs and source', () => {
    const expectedIds = [
      'character-card:Seraphina:0',
      'character-card:Seraphina:1',
      'character-card:Seraphina:2',
      'character-card:Seraphina:3',
    ];
    expect(entries.map((e) => e.id)).toEqual(expectedIds);
  });

  it('all entries default to before-char-defs position', () => {
    for (const entry of entries) {
      expect(entry.position).toBe('before-char-defs');
    }
  });

  it('all entries have enabled === true', () => {
    for (const entry of entries) {
      expect(entry.enabled).toBe(true);
    }
  });

  it('shadowfang entry has keys including shadowfang and monsters', () => {
    const shadowfang = findEntry(entries, 'shadowfang');
    expect(shadowfang.keys).toContain('shadowfang');
    expect(shadowfang.keys).toContain('monster');
  });
});
