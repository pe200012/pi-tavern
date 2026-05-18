import { readFileSync } from 'node:fs';
import type {
  CharacterCard,
  CharacterCardBookEntry,
  NormalizedRole,
  WorldInfoEntry,
  WorldInfoPosition,
  WorldInfoSelectiveLogic,
} from './types.js';

// ── constants ──────────────────────────────────────────────────

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// ── public API ─────────────────────────────────────────────────

/**
 * Read a SillyTavern character card PNG file and extract its JSON metadata.
 *
 * Expects at least one tEXt chunk with keyword `ccv3` or `chara` containing
 * base64-encoded JSON.  Prefers `ccv3` when both are present.
 */
export function readCharacterCardPng(path: string): CharacterCard {
  const buffer = readFileSync(path);
  return extractCharacterCardFromPng(buffer);
}

/**
 * Extract character card metadata from a PNG Buffer.
 *
 * Throws:
 * - Error if the buffer does not start with a valid PNG signature.
 * - Error if no `ccv3` / `chara` tEXt chunk is found.
 * - Error if base64 decode or JSON parse fails.
 */
export function extractCharacterCardFromPng(buffer: Buffer): CharacterCard {
  if (!isPng(buffer)) {
    throw new Error('Not a valid PNG file: missing PNG signature');
  }

  let offset = 8; // skip signature

  let charaRaw: string | null = null;
  let ccv3Raw: string | null = null;

  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const payloadStart = offset + 8;
    const payloadEnd = payloadStart + length;

    if (payloadEnd > buffer.length) {
      // chunk length extends past buffer — stop gracefully
      break;
    }

    if (type === 'tEXt') {
      const payload = buffer.subarray(payloadStart, payloadEnd);
      const nullIdx = payload.indexOf(0);
      if (nullIdx < 0) {
        offset = payloadEnd + 4; // skip CRC
        continue;
      }
      const keyword = payload.subarray(0, nullIdx).toString('ascii');
      const text = payload.subarray(nullIdx + 1).toString('ascii');

      if (keyword === 'ccv3') {
        ccv3Raw = text;
      } else if (keyword === 'chara') {
        charaRaw = text;
      }
    }

    if (type === 'IEND') {
      break;
    }

    // Move past payload + CRC (4 bytes)
    offset = payloadEnd + 4;
  }

  // Prefer ccv3 over chara
  const raw = ccv3Raw ?? charaRaw;
  if (!raw) {
    throw new Error(
      'No character card metadata found in PNG: missing ccv3/chara tEXt chunk',
    );
  }

  let decoded: string;
  try {
    decoded = Buffer.from(raw, 'base64').toString('utf8');
  } catch {
    throw new Error('Failed to base64-decode character card metadata');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(decoded);
  } catch {
    throw new Error('Failed to parse character card JSON');
  }

  if (typeof parsed !== 'object' || parsed === null || !('name' in parsed)) {
    throw new Error('Character card JSON missing required "name" field');
  }

  return parsed as CharacterCard;
}

/**
 * Convert a character card's embedded character book entries into
 * WorldInfoEntry objects.
 */
export function characterBookToWorldInfoEntries(input: {
  card: CharacterCard;
  sourcePath: string;
}): WorldInfoEntry[] {
  const book = input.card.data?.character_book;
  if (!book?.entries?.length) {
    return [];
  }

  const cardName = input.card.name;

  return book.entries.map((raw, index) => {
    return mapBookEntry(raw, {
      cardName,
      sourcePath: input.sourcePath,
      index,
    });
  });
}

// ── internal helpers ───────────────────────────────────────────

function isPng(buffer: Buffer): boolean {
  if (buffer.length < 8) return false;
  return PNG_SIGNATURE.equals(buffer.subarray(0, 8));
}

function mapBookEntry(
  raw: CharacterCardBookEntry,
  opts: { cardName: string; sourcePath: string; index: number },
): WorldInfoEntry {
  const id = `character-card:${opts.cardName}:${raw.id ?? opts.index}`;
  const keys = normalizeStringArray(raw.keys);
  const secondaryKeys = normalizeStringArray(raw.secondary_keys);
  const title = raw.comment ?? keys[0] ?? id;
  const enabled = raw.enabled ?? true;
  const constant = raw.constant ?? false;
  const order = asNumber(raw.insertion_order, 100);
  const position = mapPosition(raw.position, raw.extensions?.position);
  const depth = asNumber(raw.extensions?.depth, 4);
  const probability = raw.extensions?.useProbability === false
    ? 100
    : asNumber(raw.extensions?.probability, 100);

  // selectiveLogic: prefer extensions.selectiveLogic when numeric
  const selectiveLogic = mapSelectiveLogic(
    raw.selectiveLogic,
    raw.selective,
    secondaryKeys,
    raw.extensions?.selectiveLogic,
  );

  const role = mapRole(raw.extensions?.role);

  const outletName =
    typeof raw.extensions?.outlet_name === 'string' &&
    raw.extensions.outlet_name.length > 0
      ? raw.extensions.outlet_name
      : undefined;

  const content = typeof raw.content === 'string' ? raw.content : '';

  const preventRecursion = Boolean(raw.extensions?.prevent_recursion);
  const nonRecursable = Boolean(raw.extensions?.exclude_recursion);

  return {
    id,
    source: opts.sourcePath,
    title,
    enabled,
    keys,
    secondaryKeys,
    selectiveLogic,
    caseSensitive: false,
    matchWholeWords: true,
    constant,
    probability,
    order,
    position,
    depth,
    role,
    outletName,
    content,
    preventRecursion,
    nonRecursable,
    delayUntilRecursion: false,
    recursionLevel: 0,
    timedEffect: {
      stickyMessages: 0,
      cooldownMessages: 0,
      delayMessages: 0,
    },
    raw,
  };
}

function normalizeStringArray(
  value: unknown,
): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => (typeof item === 'string' ? item : '')).filter(Boolean);
}

function asNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return fallback;
}

function mapPosition(
  rawPosition: unknown,
  extPosition: unknown,
): WorldInfoPosition {
  // Prefer extensions.position when numeric
  if (typeof extPosition === 'number') {
    return positionFromNumber(extPosition);
  }
  if (typeof rawPosition === 'string') {
    return positionFromString(rawPosition);
  }
  return 'before-char-defs';
}

function positionFromNumber(n: number): WorldInfoPosition {
  switch (n) {
    case 0:
      return 'before-char-defs';
    case 1:
      return 'after-char-defs';
    case 2:
      return 'before-examples';
    case 3:
      return 'after-examples';
    case 4:
      return 'author-note-top';
    case 5:
      return 'author-note-bottom';
    case 6:
      return 'in-chat';
    case 7:
      return 'outlet';
    default:
      return 'before-char-defs';
  }
}

function positionFromString(s: string): WorldInfoPosition {
  switch (s) {
    case 'before_char':
      return 'before-char-defs';
    case 'after_char':
      return 'after-char-defs';
    case 'before_example':
      return 'before-examples';
    case 'after_example':
      return 'after-examples';
    default:
      return 'before-char-defs';
  }
}

function mapSelectiveLogic(
  rawLogic: unknown,
  selective: unknown,
  secondaryKeys: string[],
  extLogic: unknown,
): WorldInfoSelectiveLogic {
  // Prefer extensions.selectiveLogic when numeric
  const effective = typeof extLogic === 'number' ? extLogic : rawLogic;
  const num = typeof effective === 'number' ? effective : undefined;

  if (num === 1) return 'and-all';
  if (num === 2) return 'not-any';
  if (num === 3) return 'not-all';

  // 0 or undefined
  if (selective === true && secondaryKeys.length > 0) {
    return 'and-any';
  }
  return 'none';
}

function mapRole(rawRole: unknown): NormalizedRole {
  if (typeof rawRole === 'number') {
    // SillyTavern: 0=system, 1=user, 2=assistant
    switch (rawRole) {
      case 1:
        return 'user';
      case 2:
        return 'assistant';
      default:
        return 'system';
    }
  }
  if (typeof rawRole === 'string') {
    const lower = rawRole.toLowerCase();
    if (lower === 'user') return 'user';
    if (lower === 'assistant') return 'assistant';
    if (lower === 'system') return 'system';
  }
  return 'system';
}
