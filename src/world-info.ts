import type {
  PromptMessage,
  WorldInfoEntry,
  WorldInfoMatchReason,
  WorldInfoSettings,
  WorldInfoSkipReason,
} from './types.js';

// ── defaults ───────────────────────────────────────────────────

export const DEFAULT_WORLD_INFO_SETTINGS: WorldInfoSettings = {
  scanDepth: 2,
  includeNames: true,
  tokenBudget: 2048,
  caseSensitive: false,
  matchWholeWords: true,
  recursiveScan: false,
  maxRecursionSteps: 1,
};

// ── public API ─────────────────────────────────────────────────

export function normalizeWorldInfoSettings(
  settings?: Partial<WorldInfoSettings>,
): WorldInfoSettings {
  if (!settings) return { ...DEFAULT_WORLD_INFO_SETTINGS };
  return {
    scanDepth: settings.scanDepth ?? DEFAULT_WORLD_INFO_SETTINGS.scanDepth,
    includeNames:
      settings.includeNames ?? DEFAULT_WORLD_INFO_SETTINGS.includeNames,
    tokenBudget:
      settings.tokenBudget ?? DEFAULT_WORLD_INFO_SETTINGS.tokenBudget,
    caseSensitive:
      settings.caseSensitive ?? DEFAULT_WORLD_INFO_SETTINGS.caseSensitive,
    matchWholeWords:
      settings.matchWholeWords ??
      DEFAULT_WORLD_INFO_SETTINGS.matchWholeWords,
    recursiveScan:
      settings.recursiveScan ?? DEFAULT_WORLD_INFO_SETTINGS.recursiveScan,
    maxRecursionSteps:
      settings.maxRecursionSteps ??
      DEFAULT_WORLD_INFO_SETTINGS.maxRecursionSteps,
  };
}

/**
 * Build a scan buffer from the most recent history messages.
 *
 * - scanDepth ≤ 0: no history messages are scanned.
 * - includeNames: prefix each message with speaker name.
 * - extraScanText lines are appended after scanned history.
 */
export function buildWorldInfoScanBuffer(input: {
  historyMessages: PromptMessage[];
  settings: WorldInfoSettings;
  userName: string;
  charName: string;
  extraScanText?: string[];
}): { text: string; scannedMessageCount: number } {
  const {
    historyMessages,
    settings,
    userName,
    charName,
    extraScanText,
  } = input;

  const scanCount = Math.max(0, settings.scanDepth);
  const sliced =
    scanCount > 0 ? historyMessages.slice(-scanCount) : [];

  const parts: string[] = [];

  if (settings.includeNames) {
    for (const msg of sliced) {
      const prefix = roleName(msg.role, userName, charName);
      parts.push(`${prefix}: ${msg.content}`);
    }
  } else {
    for (const msg of sliced) {
      parts.push(msg.content);
    }
  }

  if (extraScanText?.length) {
    parts.push(...extraScanText);
  }

  return {
    text: parts.join('\n'),
    scannedMessageCount: sliced.length,
  };
}

/**
 * Determine whether a key uses slash-delimited regex form `/pattern/flags`.
 */
export function isRegexKey(key: string): boolean {
  if (!key.startsWith('/') || key.length < 2) return false;
  // Find the final unescaped '/'
  for (let i = key.length - 1; i > 0; i -= 1) {
    if (key[i] === '/') {
      // check if escaped
      let escapes = 0;
      let j = i - 1;
      while (j >= 0 && key[j] === '\\') {
        escapes += 1;
        j -= 1;
      }
      if (escapes % 2 === 0) {
        return true; // unescaped closing slash found
      }
    }
  }
  return false;
}

/**
 * Match a single key against a text buffer.
 *
 * For plain (non-regex) keys the matching uses the caller's effective
 * case-sensitivity and whole-word settings.  For regex keys the pattern
 * is compiled from `/pattern/flags` form.
 */
export function matchWorldInfoKey(input: {
  key: string;
  text: string;
  caseSensitive: boolean;
  matchWholeWords: boolean;
}): { matched: boolean; kind: 'plain' | 'regex' } {
  const { key, text } = input;

  if (isRegexKey(key)) {
    return matchRegexKey(key, text);
  }

  return matchPlainKey(key, text, input.caseSensitive, input.matchWholeWords);
}

/**
 * Match a single WorldInfo entry against scan text using entry-level and
 * global settings overrides.
 */
export function matchWorldInfoEntry(input: {
  entry: WorldInfoEntry;
  scanText: string;
  settings: WorldInfoSettings;
}): {
  matched: boolean;
  reason?: WorldInfoMatchReason;
  skipReason?: WorldInfoSkipReason;
  matchedKeys: string[];
} {
  const { entry, scanText, settings } = input;

  // ── short-circuit: disabled ──
  if (!entry.enabled) {
    return { matched: false, skipReason: 'disabled', matchedKeys: [] };
  }

  // ── constant ──
  if (entry.constant) {
    return { matched: true, reason: 'constant', matchedKeys: [] };
  }

  // ── empty primary keys ──
  if (!entry.keys.length) {
    return {
      matched: false,
      skipReason: 'no-primary-match',
      matchedKeys: [],
    };
  }

  // ── effective settings ──
  const caseSensitive = entry.caseSensitive || settings.caseSensitive;
  const matchWholeWords = entry.matchWholeWords && settings.matchWholeWords;

  // ── primary key matching ──
  const matchedPrimaryKeys: string[] = [];
  let primaryKind: 'plain' | 'regex' = 'plain';

  for (const key of entry.keys) {
    const result = matchWorldInfoKey({
      key,
      text: scanText,
      caseSensitive,
      matchWholeWords,
    });
    if (result.matched) {
      matchedPrimaryKeys.push(key);
      if (result.kind === 'regex') {
        primaryKind = 'regex';
      }
    }
  }

  if (!matchedPrimaryKeys.length) {
    return {
      matched: false,
      skipReason: 'no-primary-match',
      matchedKeys: [],
    };
  }

  // ── secondary filter ──
  if (entry.secondaryKeys.length > 0 && entry.selectiveLogic !== 'none') {
    const secondaryMatched: boolean[] = entry.secondaryKeys.map((key) => {
      const result = matchWorldInfoKey({
        key,
        text: scanText,
        caseSensitive,
        matchWholeWords,
      });
      return result.matched;
    });

    const passed = evaluateSecondaryFilter(
      entry.selectiveLogic,
      secondaryMatched,
    );

    if (!passed) {
      return {
        matched: false,
        skipReason: 'secondary-filter',
        matchedKeys: matchedPrimaryKeys,
      };
    }
  }

  return {
    matched: true,
    reason: primaryKind === 'regex' ? 'regex-key' : 'primary-key',
    matchedKeys: matchedPrimaryKeys,
  };
}

// ── internal helpers ───────────────────────────────────────────

function roleName(
  role: PromptMessage['role'],
  userName: string,
  charName: string,
): string {
  switch (role) {
    case 'user':
      return userName;
    case 'assistant':
      return charName;
    default:
      return 'System';
  }
}

function matchPlainKey(
  key: string,
  text: string,
  caseSensitive: boolean,
  matchWholeWords: boolean,
): { matched: boolean; kind: 'plain' } {
  const escaped = escapeRegExp(key);

  if (matchWholeWords) {
    const flags = `u${caseSensitive ? '' : 'i'}`;
    const pattern = new RegExp(
      `(^|[^\\p{L}\\p{N}_])${escaped}($|[^\\p{L}\\p{N}_])`,
      flags,
    );
    return { matched: pattern.test(text), kind: 'plain' };
  }

  // substring match — no word boundaries
  const flags = caseSensitive ? 'u' : 'iu';
  const pattern = new RegExp(escaped, flags);
  return { matched: pattern.test(text), kind: 'plain' };
}

function matchRegexKey(
  key: string,
  text: string,
): { matched: boolean; kind: 'regex' } {
  // Parse /pattern/flags — find last unescaped /
  let lastSlash = -1;
  for (let i = key.length - 1; i > 0; i -= 1) {
    if (key[i] === '/') {
      let escapes = 0;
      let j = i - 1;
      while (j >= 0 && key[j] === '\\') {
        escapes += 1;
        j -= 1;
      }
      if (escapes % 2 === 0) {
        lastSlash = i;
        break;
      }
    }
  }

  if (lastSlash <= 1) {
    // no valid closing slash, or empty pattern
    return { matched: false, kind: 'regex' };
  }

  const pattern = key.slice(1, lastSlash);
  const flags = key.slice(lastSlash + 1);

  try {
    const regex = new RegExp(pattern, flags);
    return { matched: regex.test(text), kind: 'regex' };
  } catch {
    return { matched: false, kind: 'regex' };
  }
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function evaluateSecondaryFilter(
  logic: 'and-any' | 'and-all' | 'not-any' | 'not-all',
  matched: boolean[],
): boolean {
  if (matched.length === 0) return logic === 'not-all'; // vacuously true for not-all

  const trueCount = matched.filter(Boolean).length;

  switch (logic) {
    case 'and-any':
      return trueCount > 0;
    case 'and-all':
      return trueCount === matched.length;
    case 'not-any':
      return trueCount === 0;
    case 'not-all':
      return trueCount < matched.length;
  }
}
