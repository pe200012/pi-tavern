import type {
  InChatPromptMessage,
  PromptMessage,
  RuntimeState,
  WorldInfoActivationResult,
  WorldInfoActivationTraceEvent,
  WorldInfoEntry,
  WorldInfoMatchReason,
  WorldInfoRoutingTrace,
  WorldInfoSettings,
  WorldInfoSkipReason,
  WorldInfoTrace,
} from './types.js';

import { approximateTokenCount } from './budget.js';
import { createInChatPrompt } from './in-chat.js';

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

// ── activation & routing ───────────────────────────────────────

/**
 * Create a zero-filled WorldInfoTrace with provided settings (or defaults).
 */
export function createEmptyWorldInfoTrace(
  settings?: Partial<WorldInfoSettings>,
): WorldInfoTrace {
  const normalized = normalizeWorldInfoSettings(settings);
  return {
    settings: normalized,
    scannedMessageCount: 0,
    scanBufferLength: 0,
    activatedEntryIds: [],
    skippedEntryIds: [],
    events: [],
    routing: [],
    usedTokens: 0,
    remainingTokens: normalized.tokenBudget,
  };
}

/**
 * Deterministic probability roll using a FNV-1a-style hash of seed + entryId.
 * Returns an integer in [0, 99].  Entry activates when roll < probability.
 */
export function stableProbabilityRoll(
  seed: number,
  entryId: string,
): number {
  let hash = seed >>> 0;
  for (const ch of entryId) {
    hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0;
  }
  return hash % 100;
}

/**
 * Evaluate, budget, activate, and route a set of WorldInfo entries against
 * chat history and runtime state.  Returns the routing result and a trace.
 */
export function activateWorldInfo(input: {
  entries: WorldInfoEntry[];
  historyMessages: PromptMessage[];
  runtimeState: RuntimeState;
  settings?: Partial<WorldInfoSettings>;
  extraScanText?: string[];
}): WorldInfoActivationResult {
  const settings = normalizeWorldInfoSettings(input.settings);

  // ── build scan buffer ──
  const scanResult = buildWorldInfoScanBuffer({
    historyMessages: input.historyMessages,
    settings,
    userName: input.runtimeState.userName,
    charName: input.runtimeState.charName,
    extraScanText: input.extraScanText,
  });

  const scanText = scanResult.text;

  // ── phase 1: match every entry ──
  const phase1Skips: WorldInfoActivationTraceEvent[] = [];
  const candidates: Array<{
    entry: WorldInfoEntry;
    reason: WorldInfoMatchReason;
    matchedKeys: string[];
    originalIndex: number;
  }> = [];

  for (let i = 0; i < input.entries.length; i += 1) {
    const entry = input.entries[i]!;
    const matchResult = matchWorldInfoEntry({
      entry,
      scanText,
      settings,
    });

    if (!matchResult.matched) {
      // Record skip immediately for disabled / no-primary / secondary-filter
      phase1Skips.push({
        entryId: entry.id,
        title: entry.title,
        activated: false,
        skipReason: matchResult.skipReason,
        matchedKeys: matchResult.matchedKeys,
        tokenCount: 0,
        budgetBefore: settings.tokenBudget,
        budgetAfter: settings.tokenBudget,
        position: entry.position,
        order: entry.order,
      });
      continue;
    }

    candidates.push({
      entry,
      reason: matchResult.reason!,
      matchedKeys: matchResult.matchedKeys,
      originalIndex: i,
    });
  }

  // ── budget priority order ──
  // 1. Constant entries first, then keyword/regex matches.
  // 2. Within each group, higher `order` has budget priority.
  // 3. Stable tie-breaker by original entry index.
  const sortedCandidates = [...candidates].sort((a, b) => {
    if (a.entry.constant && !b.entry.constant) return -1;
    if (!a.entry.constant && b.entry.constant) return 1;
    if (a.entry.order !== b.entry.order) {
      return b.entry.order - a.entry.order;
    }
    return a.originalIndex - b.originalIndex;
  });

  // ── phase 2: content / probability / budget ──
  let remainingBudget = settings.tokenBudget;
  const phase2Events: WorldInfoActivationTraceEvent[] = [];
  const activated: Array<{
    entry: WorldInfoEntry;
    tokenCount: number;
  }> = [];

  for (const candidate of sortedCandidates) {
    const { entry, reason, matchedKeys } = candidate;

    // ── content gate ──
    if (!entry.content || entry.content.trim().length === 0) {
      const event: WorldInfoActivationTraceEvent = {
        entryId: entry.id,
        title: entry.title,
        activated: false,
        reason,
        skipReason: 'empty-content',
        matchedKeys,
        tokenCount: 0,
        budgetBefore: remainingBudget,
        budgetAfter: remainingBudget,
        position: entry.position,
        order: entry.order,
      };
      phase2Events.push(event);
      continue;
    }

    // ── outlet-name gate ──
    if (
      entry.position === 'outlet' &&
      (!entry.outletName || entry.outletName.trim().length === 0)
    ) {
      const event: WorldInfoActivationTraceEvent = {
        entryId: entry.id,
        title: entry.title,
        activated: false,
        reason,
        skipReason: 'missing-outlet-name',
        matchedKeys,
        tokenCount: 0,
        budgetBefore: remainingBudget,
        budgetAfter: remainingBudget,
        position: entry.position,
        order: entry.order,
      };
      phase2Events.push(event);
      continue;
    }

    // ── probability gate ──
    if (entry.probability <= 0) {
      const event: WorldInfoActivationTraceEvent = {
        entryId: entry.id,
        title: entry.title,
        activated: false,
        reason,
        skipReason: 'probability',
        matchedKeys,
        tokenCount: 0,
        budgetBefore: remainingBudget,
        budgetAfter: remainingBudget,
        position: entry.position,
        order: entry.order,
      };
      phase2Events.push(event);
      continue;
    }

    if (entry.probability < 100) {
      const roll = stableProbabilityRoll(input.runtimeState.seed, entry.id);
      if (roll >= entry.probability) {
        const event: WorldInfoActivationTraceEvent = {
          entryId: entry.id,
          title: entry.title,
          activated: false,
          reason,
          skipReason: 'probability',
          matchedKeys,
          tokenCount: 0,
          budgetBefore: remainingBudget,
          budgetAfter: remainingBudget,
          position: entry.position,
          order: entry.order,
        };
        phase2Events.push(event);
        continue;
      }
    }

    // ── budget gate ──
    const tokenCount = approximateTokenCount(entry.content);

    if (tokenCount > remainingBudget) {
      const event: WorldInfoActivationTraceEvent = {
        entryId: entry.id,
        title: entry.title,
        activated: false,
        reason,
        skipReason: 'budget-exhausted',
        matchedKeys,
        tokenCount,
        budgetBefore: remainingBudget,
        budgetAfter: remainingBudget,
        position: entry.position,
        order: entry.order,
      };
      phase2Events.push(event);
      continue;
    }

    // ── activate ──
    const budgetBefore = remainingBudget;
    remainingBudget -= tokenCount;

    phase2Events.push({
      entryId: entry.id,
      title: entry.title,
      activated: true,
      reason,
      matchedKeys,
      tokenCount,
      budgetBefore,
      budgetAfter: remainingBudget,
      position: entry.position,
      order: entry.order,
    });

    activated.push({ entry, tokenCount });
  }

  // ── phase 3: route activated entries ──
  const routingResult = routeWorldInfoEntries({
    entries: activated.map((a) => ({ entry: a.entry, tokenCount: a.tokenCount })),
    settings,
  });

  // ── assemble trace ──
  // events: phase-1 skips (entry-index order) + phase-2 events (budget-priority order)
  const events = [...phase1Skips, ...phase2Events];

  const trace: WorldInfoTrace = {
    settings,
    scannedMessageCount: scanResult.scannedMessageCount,
    scanBufferLength: scanResult.text.length,
    activatedEntryIds: activated.map((a) => a.entry.id),
    skippedEntryIds: [
      ...phase1Skips.map((e) => e.entryId),
      ...phase2Events.filter((e) => !e.activated).map((e) => e.entryId),
    ],
    events,
    routing: routingResult.routing,
    usedTokens: settings.tokenBudget - remainingBudget,
    remainingTokens: remainingBudget,
  };

  return {
    dynamicSlots: routingResult.dynamicSlots,
    inChatPrompts: routingResult.inChatPrompts,
    outlets: routingResult.outlets,
    trace,
  };
}

/**
 * Route activated WorldInfo entries into dynamic slots, in-chat prompts,
 * and outlets.
 *
 * Within each route target, entries follow SillyTavern's prompt construction
 * order: entries are sorted by insertion order descending, then before/after
 * style buckets prepend each content item.  This places lower order entries
 * closer to the top, higher order entries closer to the end, and reverses
 * same-order items inside those prepended buckets.
 */
export function routeWorldInfoEntries(input: {
  entries: Array<{ entry: WorldInfoEntry; tokenCount: number }>;
  settings: WorldInfoSettings;
}): Pick<WorldInfoActivationResult, 'dynamicSlots' | 'inChatPrompts' | 'outlets'> & {
  routing: WorldInfoRoutingTrace[];
} {
  const dynamicSlots: WorldInfoActivationResult['dynamicSlots'] = {};
  const inChatPrompts: InChatPromptMessage[] = [];
  const outlets: Record<string, string> = {};
  const routing: WorldInfoRoutingTrace[] = [];

  // Group entries by position
  const groups = new Map<
    WorldInfoEntry['position'],
    Array<{ entry: WorldInfoEntry; inputIndex: number }>
  >();

  for (let i = 0; i < input.entries.length; i += 1) {
    const { entry } = input.entries[i]!;
    const bucket = groups.get(entry.position) ?? [];
    bucket.push({ entry, inputIndex: i });
    groups.set(entry.position, bucket);
  }

  // Process each position group
  for (const [position, groupEntries] of groups) {
    const sorted = sortBySillyTavernWorldInfoOrder(groupEntries);
    const promptOrdered = usesPrependRouting(position)
      ? [...sorted].reverse()
      : sorted;
    const concatenated = promptOrdered.map((s) => s.entry.content).join('\n');

    switch (position) {
      case 'before-char-defs':
        dynamicSlots.worldInfoBefore = concatenated;
        break;
      case 'after-char-defs':
        dynamicSlots.worldInfoAfter = concatenated;
        break;
      case 'before-examples':
        dynamicSlots.worldInfoExamplesBefore = concatenated;
        break;
      case 'after-examples':
        dynamicSlots.worldInfoExamplesAfter = concatenated;
        break;
      case 'author-note-top':
        dynamicSlots.authorNoteTop = concatenated;
        break;
      case 'author-note-bottom':
        dynamicSlots.authorNoteBottom = concatenated;
        break;
      case 'in-chat':
        for (const s of promptOrdered) {
          const promptMsg: PromptMessage = {
            role: s.entry.role,
            content: s.entry.content,
            sourceNodeIds: [`world-info:${s.entry.id}`],
            slot: 'in-chat',
          };
          inChatPrompts.push(
            createInChatPrompt(promptMsg, {
              depth: s.entry.depth,
              order: s.entry.order,
            }),
          );
        }
        break;
      case 'outlet':
        for (const s of promptOrdered) {
          const name = s.entry.outletName!;
          if (outlets[name]) {
            outlets[name] += '\n' + s.entry.content;
          } else {
            outlets[name] = s.entry.content;
          }
        }
        break;
    }

    // Build routing trace for this group
    for (const s of promptOrdered) {
      const traceItem: WorldInfoRoutingTrace = {
        entryId: s.entry.id,
        position: s.entry.position,
        contentLength: s.entry.content.length,
      };

      if (s.entry.position === 'in-chat') {
        traceItem.depth = s.entry.depth;
        traceItem.role = s.entry.role;
      } else if (s.entry.position === 'outlet') {
        traceItem.outletName = s.entry.outletName;
      } else {
        // Map position to DynamicPromptSlots key
        traceItem.slot = positionToSlot(s.entry.position);
      }

      routing.push(traceItem);
    }
  }

  return { dynamicSlots, inChatPrompts, outlets, routing };
}

function sortBySillyTavernWorldInfoOrder<T extends { entry: WorldInfoEntry; inputIndex: number }>(
  entries: T[],
): T[] {
  return [...entries].sort((a, b) => {
    if (a.entry.order !== b.entry.order) return b.entry.order - a.entry.order;
    return a.inputIndex - b.inputIndex;
  });
}

function usesPrependRouting(position: WorldInfoEntry['position']): boolean {
  return position !== 'outlet';
}

// ── internal ───────────────────────────────────────────────────

function positionToSlot(
  position: WorldInfoEntry['position'],
): keyof WorldInfoActivationResult['dynamicSlots'] | undefined {
  switch (position) {
    case 'before-char-defs':
      return 'worldInfoBefore';
    case 'after-char-defs':
      return 'worldInfoAfter';
    case 'before-examples':
      return 'worldInfoExamplesBefore';
    case 'after-examples':
      return 'worldInfoExamplesAfter';
    case 'author-note-top':
      return 'authorNoteTop';
    case 'author-note-bottom':
      return 'authorNoteBottom';
    default:
      return undefined;
  }
}
