# Preset2Agent Phase 4 World Info Activation Trace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Execute one task at a time. Each task must finish with verification and review.

**Goal:** Add a deterministic World Info provider that can activate lorebook entries from chat history, route activated content into Prompt Manager slots, inject @D entries into chat history, resolve outlet content before macro rendering, and record a replayable activation trace. Phase 4 tests use `default_Seraphina.png` as the character fixture.

**External reference checked:** SillyTavern World Info docs at `https://docs.sillytavern.app/usage/core-concepts/worldinfo/`. Relevant behaviors used here: scan depth scans recent messages; include names prefixes scanned messages; keys can be plaintext or `/regex/flags`; insertion positions include before/after character definitions, example messages, Author's Note, @D, and outlet; context budget gates activated entry content; constant entries activate ahead of keyword entries; outlets are resolved by `{{outlet::Name}}` macros after WI evaluation.

**Current repo context:** sample preset JSON files contain only Prompt Manager slots (`worldInfoBefore`, `worldInfoAfter`). `default_Seraphina.png` is a SillyTavern character card PNG with `chara` and `ccv3` tEXt chunks. Its embedded character book is named `Eldoria` and currently has 4 enabled entries: `eldoria`, `shadowfang`, `glade`, and `power`. Phase 4 uses this PNG as the primary integration fixture and keeps typed in-memory entries for narrow unit tests.

---

## Scope

Deliverables:

- `WorldInfoEntry` schema and activation settings.
- Minimal SillyTavern PNG character card reader for `chara` / `ccv3` text chunks.
- Character book → `WorldInfoEntry[]` mapper using `default_Seraphina.png` in tests.
- Keyword matcher for plaintext keys and JavaScript-style slash regex keys.
- Constant entry activation.
- Optional filter logic: AND ANY, AND ALL, NOT ANY, NOT ALL.
- Scan buffer builder with scan depth and optional speaker names.
- Budget-aware activation with deterministic ordering.
- Routing into:
  - `worldInfoBefore`
  - `worldInfoAfter`
  - `worldInfoExamplesBefore`
  - `worldInfoExamplesAfter`
  - `authorNoteTop`
  - `authorNoteBottom`
  - @D in-chat prompts
  - outlets for `{{outlet::Name}}`
- Renderer integration via optional `worldInfo` input.
- Trace artifact fields for activation, routing, budget decisions, and skips.
- Public exports and design spec implementation results.

Later phases handle:

- Parsing standalone SillyTavern lorebook JSON files from disk.
- Vector Storage matching.
- Timed effect state transitions across persisted chats.
- Recursive scan chains across multiple sweeps.
- Character/persona/chat lore source precedence.

Phase 4 records timed-effect metadata and recursion flags in trace types, while the first implementation evaluates one deterministic non-recursive activation pass.

---

## File Structure

Create or modify these files:

```txt
src/types.ts
src/character-card.ts
src/world-info.ts
src/render.ts
src/trace.ts
src/index.ts
tests/character-card.test.ts
tests/world-info.test.ts
tests/render-world-info.test.ts
tests/trace.test.ts
docs/superpowers/specs/2026-05-18-preset2agent-design.md
```

Responsibilities:

| File | Responsibility |
|---|---|
| `src/types.ts` | Add World Info schema, settings, activation result, trace, render input types |
| `src/character-card.ts` | Read ST character card PNG metadata and map embedded character books to WorldInfo entries |
| `src/world-info.ts` | Pure scan/match/activate/route functions |
| `src/render.ts` | Accept `worldInfo`, merge dynamic slots/outlets/in-chat prompts, attach trace |
| `src/trace.ts` | Add summary counts and artifact worldInfo trace |
| `src/index.ts` | Export `world-info` module |
| `tests/character-card.test.ts` | Verify `default_Seraphina.png` metadata extraction and character book mapping |
| `tests/world-info.test.ts` | Unit tests for scan, matching, filters, budget, routing |
| `tests/render-world-info.test.ts` | Renderer integration tests using 夏瑾 slots, `default_Seraphina.png`, and synthetic outlet prompts |
| `tests/trace.test.ts` | Trace artifact regression tests for World Info fields |
| design spec | Append Phase 4 Implementation Results |

---

## Core Design

### Seraphina character card fixture

Use `default_Seraphina.png` as the canonical Phase 4 testing character.

The file contains these PNG chunks:

```txt
IHDR
IDAT
tEXt chara=<base64 JSON>
tEXt ccv3=<base64 JSON>
IEND
```

Reader behavior:

- Parse PNG chunks directly with Node `Buffer`; no image dependency is required.
- Read `tEXt` chunks with keys `ccv3` and `chara`.
- Prefer `ccv3` when both chunks are present.
- Base64-decode the value and parse JSON.
- Validate at least `name`, `data`, and `data.character_book.entries` shape for fixture usage.

Production symbols:

```ts
export type CharacterCardBookEntry = JsonObject & {
  id?: number | string;
  keys?: string[];
  secondary_keys?: string[];
  comment?: string;
  content?: string;
  constant?: boolean;
  selective?: boolean;
  selectiveLogic?: number;
  insertion_order?: number;
  enabled?: boolean;
  position?: string;
  use_regex?: boolean;
  extensions?: JsonObject & {
    position?: number;
    probability?: number;
    useProbability?: boolean;
    depth?: number;
    selectiveLogic?: number;
    outlet_name?: string;
    exclude_recursion?: boolean;
    prevent_recursion?: boolean;
    role?: NormalizedRole | number | string;
  };
};

export type CharacterCardBook = JsonObject & {
  name?: string;
  entries?: CharacterCardBookEntry[];
};

export type CharacterCard = JsonObject & {
  name: string;
  data?: JsonObject & {
    character_book?: CharacterCardBook;
  };
};
```

`src/character-card.ts` exports:

```ts
export function readCharacterCardPng(path: string): CharacterCard;
export function extractCharacterCardFromPng(buffer: Buffer): CharacterCard;
export function characterBookToWorldInfoEntries(input: {
  card: CharacterCard;
  sourcePath: string;
}): WorldInfoEntry[];
```

Mapping rules for Seraphina's embedded character book:

| Character book field | WorldInfoEntry field |
|---|---|
| `id` | `id = character-card:${card.name}:${id}` |
| `comment` | `title` |
| `keys` | `keys` |
| `secondary_keys` | `secondaryKeys` |
| `content` | `content` |
| `constant` | `constant` |
| `enabled` | `enabled` |
| `insertion_order` | `order` |
| `position='before_char'` or `extensions.position=0` | `position='before-char-defs'` |
| `extensions.depth` | `depth` |
| `extensions.probability` with `useProbability=true` | `probability` |
| `extensions.outlet_name` | `outletName` |
| `extensions.selectiveLogic` | `selectiveLogic` |

Fixture expectations:

```ts
const card = readCharacterCardPng('default_Seraphina.png');
expect(card.name).toBe('Seraphina');
const entries = characterBookToWorldInfoEntries({
  card,
  sourcePath: 'default_Seraphina.png',
});
expect(entries).toHaveLength(4);
expect(entries.map((entry) => entry.title)).toEqual([
  'eldoria',
  'shadowfang',
  'glade',
  'power',
]);
```

### World Info positions

Use explicit symbolic positions. These map onto SillyTavern UI positions while keeping TypeScript API stable.

```ts
export type WorldInfoPosition =
  | 'before-char-defs'
  | 'after-char-defs'
  | 'before-examples'
  | 'after-examples'
  | 'author-note-top'
  | 'author-note-bottom'
  | 'in-chat'
  | 'outlet';
```

### Entry schema

```ts
export type WorldInfoSelectiveLogic =
  | 'none'
  | 'and-any'
  | 'and-all'
  | 'not-any'
  | 'not-all';

export type WorldInfoTimedEffect = {
  stickyMessages: number;
  cooldownMessages: number;
  delayMessages: number;
};

export type WorldInfoEntry = {
  id: string;
  source: string;
  title: string;
  enabled: boolean;
  keys: string[];
  secondaryKeys: string[];
  selectiveLogic: WorldInfoSelectiveLogic;
  caseSensitive: boolean;
  matchWholeWords: boolean;
  constant: boolean;
  probability: number;
  order: number;
  position: WorldInfoPosition;
  depth: number;
  role: NormalizedRole;
  outletName?: string;
  content: string;
  preventRecursion: boolean;
  nonRecursable: boolean;
  delayUntilRecursion: boolean;
  recursionLevel: number;
  timedEffect: WorldInfoTimedEffect;
  raw?: JsonObject;
};
```

Field rules:

- `enabled=false` entries are skipped and traced.
- `constant=true` entries activate regardless of keys.
- `probability` uses range 0..100. Phase 4 supports deterministic values: `100` activates, `0` skips. Intermediate values use seeded `RuntimeState.seed` through a stable hash function in `world-info.ts`.
- `position='in-chat'` uses `depth`, `role`, and `order` to create `InChatPromptMessage`.
- `position='outlet'` requires `outletName`; entries with blank outlet names are skipped with reason `missing-outlet-name`.
- Timed effect fields are recorded in trace metadata during Phase 4.

### Settings and render input

```ts
export type WorldInfoSettings = {
  scanDepth: number;
  includeNames: boolean;
  tokenBudget: number;
  caseSensitive: boolean;
  matchWholeWords: boolean;
  recursiveScan: boolean;
  maxRecursionSteps: number;
};

export type WorldInfoInput = {
  entries: WorldInfoEntry[];
  settings?: Partial<WorldInfoSettings>;
  extraScanText?: string[];
};
```

Defaults:

```ts
export const DEFAULT_WORLD_INFO_SETTINGS: WorldInfoSettings = {
  scanDepth: 2,
  includeNames: true,
  tokenBudget: 2048,
  caseSensitive: false,
  matchWholeWords: true,
  recursiveScan: false,
  maxRecursionSteps: 1,
};
```

`RenderPromptPlanInput` gains:

```ts
worldInfo?: WorldInfoInput;
```

### Trace types

```ts
export type WorldInfoMatchReason =
  | 'constant'
  | 'primary-key'
  | 'regex-key';

export type WorldInfoSkipReason =
  | 'disabled'
  | 'no-primary-match'
  | 'secondary-filter'
  | 'probability'
  | 'budget-exhausted'
  | 'empty-content'
  | 'missing-outlet-name';

export type WorldInfoActivationTraceEvent = {
  entryId: string;
  title: string;
  activated: boolean;
  reason?: WorldInfoMatchReason;
  skipReason?: WorldInfoSkipReason;
  matchedKeys: string[];
  tokenCount: number;
  budgetBefore: number;
  budgetAfter: number;
  position: WorldInfoPosition;
  order: number;
};

export type WorldInfoRoutingTrace = {
  entryId: string;
  position: WorldInfoPosition;
  slot?: keyof DynamicPromptSlots;
  outletName?: string;
  depth?: number;
  role?: NormalizedRole;
  contentLength: number;
};

export type WorldInfoTrace = {
  settings: WorldInfoSettings;
  scannedMessageCount: number;
  scanBufferLength: number;
  activatedEntryIds: string[];
  skippedEntryIds: string[];
  events: WorldInfoActivationTraceEvent[];
  routing: WorldInfoRoutingTrace[];
  usedTokens: number;
  remainingTokens: number;
};
```

`GenerationTrace` gains:

```ts
worldInfo: WorldInfoTrace;
```

`TraceSummary` gains:

```ts
worldInfoActivatedCount: number;
worldInfoSkippedCount: number;
worldInfoUsedTokens: number;
```

`TraceArtifact` gains:

```ts
worldInfo: WorldInfoTrace;
```

### Activation result

```ts
export type WorldInfoActivationResult = {
  dynamicSlots: DynamicPromptSlots;
  inChatPrompts: InChatPromptMessage[];
  outlets: Record<string, string>;
  trace: WorldInfoTrace;
};
```

---

## Task 1: Add Character Card Fixture Reader, World Info Types, and Pure Matcher

**Files:**
- Modify: `src/types.ts`
- Create: `src/character-card.ts`
- Create: `src/world-info.ts`
- Create: `tests/character-card.test.ts`
- Create: `tests/world-info.test.ts`

### Step 1: Add types

Add all World Info and Character Card types from Core Design to `src/types.ts` near runtime/render types.

### Step 2: Add Seraphina PNG character card tests

Create `tests/character-card.test.ts`.

Required tests:

1. `readCharacterCardPng('default_Seraphina.png')` returns a card named `Seraphina`.
2. The embedded character book is named `Eldoria`.
3. `characterBookToWorldInfoEntries` returns 4 entries.
4. Entry titles equal `['eldoria', 'shadowfang', 'glade', 'power']`.
5. All mapped entries have `source === 'default_Seraphina.png'`.
6. The first entry has keys including `eldoria`, content containing `Eldoria`, `position === 'before-char-defs'`, `order === 100`, and `probability === 100`.
7. The reader prefers `ccv3` over `chara` when both chunks exist.

### Step 3: Implement `src/character-card.ts`

Implementation requirements:

- Validate PNG signature.
- Iterate chunks by length/type/data/crc.
- Read uncompressed `tEXt` chunks.
- Split tEXt payload at the first null byte into `keyword` and `text`.
- Decode `ccv3` and `chara` values from base64 JSON.
- Prefer `ccv3`.
- Throw clear errors for invalid PNG signature, missing character metadata, invalid base64, and invalid JSON.
- Map embedded character book entries to `WorldInfoEntry[]` using the Core Design mapping table.

### Step 4: Add `src/world-info.ts` matcher exports

Add these exports to `src/world-info.ts`:

```ts
export const DEFAULT_WORLD_INFO_SETTINGS: WorldInfoSettings = { ... };

export function normalizeWorldInfoSettings(
  settings?: Partial<WorldInfoSettings>,
): WorldInfoSettings;

export function buildWorldInfoScanBuffer(input: {
  historyMessages: PromptMessage[];
  settings: WorldInfoSettings;
  userName: string;
  charName: string;
  extraScanText?: string[];
}): { text: string; scannedMessageCount: number };

export function isRegexKey(key: string): boolean;

export function matchWorldInfoKey(input: {
  key: string;
  text: string;
  caseSensitive: boolean;
  matchWholeWords: boolean;
}): { matched: boolean; kind: 'plain' | 'regex' };

export function matchWorldInfoEntry(input: {
  entry: WorldInfoEntry;
  scanText: string;
  settings: WorldInfoSettings;
}): {
  matched: boolean;
  reason?: WorldInfoMatchReason;
  skipReason?: WorldInfoSkipReason;
  matchedKeys: string[];
};
```

### Step 5: Implement matcher details

Scan buffer:

- Use the last `settings.scanDepth` messages from `historyMessages`.
- `scanDepth <= 0` scans zero history messages and keeps `extraScanText`.
- If `includeNames=true`, prefix each message with:
  - user role → `userName: content`
  - assistant role → `charName: content`
  - system role → `System: content`
- Join lines with `\n`.
- Append `extraScanText` lines after scanned messages.

Plaintext matching:

- Use entry-level `caseSensitive` and `matchWholeWords` first.
- Entry default values may inherit from settings when entry uses `caseSensitive=false` and settings override is active. Keep implementation explicit: `entry.caseSensitive || settings.caseSensitive`, `entry.matchWholeWords && settings.matchWholeWords`.
- For whole-word matching, escape the key and use Unicode-aware boundaries:

```ts
const escaped = escapeRegExp(key);
const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}($|[^\\p{L}\\p{N}_])`, flags);
```

Regex matching:

- Slash form: `/pattern/flags`.
- Use a safe parser that finds the final unescaped `/` delimiter.
- Invalid regex keys return `{ matched: false, kind: 'regex' }` and keep evaluation running.
- Tests should include `/ru+fus/i`.

Secondary filter logic:

- `none`: primary match controls activation.
- `and-any`: at least one secondary key matches.
- `and-all`: every secondary key matches.
- `not-any`: zero secondary keys match.
- `not-all`: less than all secondary keys match.

Constants:

- `constant=true` returns matched with reason `constant` before primary key evaluation.
- Empty content still returns matched here; activation stage skips it with `empty-content`.

### Step 6: Unit tests

Create `tests/world-info.test.ts` with helper entries:

```ts
function entry(overrides: Partial<WorldInfoEntry>): WorldInfoEntry { ... }
function msg(role: PromptMessage['role'], content: string): PromptMessage { ... }
```

Required tests:

1. `buildWorldInfoScanBuffer` scans the last N messages.
2. `includeNames=true` prefixes user/assistant/system names.
3. `scanDepth=0` scans only `extraScanText`.
4. Plain keyword matches case-insensitively by default.
5. Case-sensitive entry requires exact case.
6. Whole-word matching avoids substring activation for Latin text.
7. Slash regex key activates an entry.
8. Constant entry activates without keys.
9. `and-any`, `and-all`, `not-any`, `not-all` filters each behave as specified.
10. Disabled entry returns skip reason `disabled`.
11. Seraphina fixture entry `eldoria` activates when scan text mentions `Eldoria`.
12. Seraphina fixture entry `shadowfang` activates when scan text mentions `shadowfang` or `monsters`.

### Step 7: Verify

```bash
npm test -- tests/character-card.test.ts tests/world-info.test.ts
npm run typecheck
npm test
```

### Step 5: Commit

```bash
jj status
jj commit -m "feat: add character card world info matcher"
```

---

## Task 2: Add Activation, Budget, and Routing

**Files:**
- Modify: `src/world-info.ts`
- Modify: `src/types.ts` if Task 1 left result types incomplete
- Update: `tests/world-info.test.ts`

### Step 1: Add activation functions

Add exports:

```ts
export function createEmptyWorldInfoTrace(
  settings?: Partial<WorldInfoSettings>,
): WorldInfoTrace;

export function activateWorldInfo(input: {
  entries: WorldInfoEntry[];
  historyMessages: PromptMessage[];
  runtimeState: RuntimeState;
  settings?: Partial<WorldInfoSettings>;
  extraScanText?: string[];
}): WorldInfoActivationResult;

export function routeWorldInfoEntries(input: {
  entries: Array<{ entry: WorldInfoEntry; tokenCount: number }>;
  settings: WorldInfoSettings;
}): Pick<WorldInfoActivationResult, 'dynamicSlots' | 'inChatPrompts' | 'outlets'> & {
  routing: WorldInfoRoutingTrace[];
};
```

### Step 2: Activation order and budget

Selection order:

1. Constant entries first.
2. Keyword/regex matches after constants.
3. Within each group, higher `order` has budget priority.
4. Final rendered content for a given route is sorted by `order` ascending, matching Prompt Manager insertion-order reading order.

Budget:

- Token count uses `approximateTokenCount(entry.content)`.
- Skip entries whose token count would exceed remaining budget, with `budget-exhausted`.
- Empty content skips with `empty-content`.
- Token budget `<= 0` activates zero content entries and records skips for content-bearing matches.

Probability:

- `probability >= 100` activates.
- `probability <= 0` skips with `probability`.
- `0 < probability < 100` uses stable deterministic roll:

```ts
export function stableProbabilityRoll(seed: number, entryId: string): number;
```

Implementation sketch:

```ts
function stableProbabilityRoll(seed: number, entryId: string): number {
  let hash = seed >>> 0;
  for (const ch of entryId) {
    hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0;
  }
  return hash % 100;
}
```

Activate when `roll < probability`.

### Step 3: Routing map

Route activated entries:

| Position | Target |
|---|---|
| `before-char-defs` | `dynamicSlots.worldInfoBefore` |
| `after-char-defs` | `dynamicSlots.worldInfoAfter` |
| `before-examples` | `dynamicSlots.worldInfoExamplesBefore` |
| `after-examples` | `dynamicSlots.worldInfoExamplesAfter` |
| `author-note-top` | `dynamicSlots.authorNoteTop` |
| `author-note-bottom` | `dynamicSlots.authorNoteBottom` |
| `in-chat` | `InChatPromptMessage` using entry role/depth/order |
| `outlet` | `outlets[outletName]` |

Extend `DynamicPromptSlots` in `src/types.ts`:

```ts
worldInfoExamplesBefore?: string;
worldInfoExamplesAfter?: string;
authorNoteTop?: string;
authorNoteBottom?: string;
```

Concatenate multiple entries in a route with `\n\n`.

### Step 4: Activation/routing tests

Add tests to `tests/world-info.test.ts`:

1. Constant entries consume budget before keyword entries.
2. Budget skip records `budget-exhausted` with budgetBefore/budgetAfter.
3. Higher-order entries get budget priority within keyword matches.
4. Route before/after char defs into `worldInfoBefore` / `worldInfoAfter`.
5. Route examples and Author's Note positions into new dynamic slots.
6. Route @D entry into `inChatPrompts` with role/depth/order.
7. Route outlet entries into `outlets` grouped by name and sorted by order ascending.
8. Missing outlet name records `missing-outlet-name` skip.
9. Probability 0 skips and probability 100 activates.
10. Deterministic probability produces repeatable activation for same seed and entry ID.

### Step 5: Verify

```bash
npm test -- tests/world-info.test.ts
npm run typecheck
npm test
```

### Step 6: Commit

```bash
jj status
jj commit -m "feat: activate and route world info entries"
```

---

## Task 3: Integrate World Info into Renderer and Trace Artifact

**Files:**
- Modify: `src/render.ts`
- Modify: `src/trace.ts`
- Modify: `src/types.ts`
- Create: `tests/render-world-info.test.ts`
- Update: `tests/trace.test.ts`

### Step 1: Renderer input

In `src/render.ts`, extend `RenderPromptPlanInput`:

```ts
worldInfo?: WorldInfoInput;
```

Import:

```ts
import {
  activateWorldInfo,
  createEmptyWorldInfoTrace,
} from './world-info.js';
```

### Step 2: Activation timing

World Info activation happens after runtime state defaults are created and before prompt node macro rendering.

Implementation sketch:

```ts
const historyMessages = input.historyMessages ?? [];
const worldInfoResult = input.worldInfo
  ? activateWorldInfo({
      entries: input.worldInfo.entries,
      historyMessages,
      runtimeState: initialState,
      settings: input.worldInfo.settings,
      extraScanText: input.worldInfo.extraScanText,
    })
  : {
      dynamicSlots: {},
      inChatPrompts: [],
      outlets: {},
      trace: createEmptyWorldInfoTrace(input.worldInfo?.settings),
    };

const dynamicSlotsWithWorldInfo = mergeDynamicSlots(
  dynamicSlots,
  worldInfoResult.dynamicSlots,
);
const initialStateWithOutlets = {
  ...initialState,
  variables: {
    ...initialState.variables,
    outlets: mergeOutletStores(
      initialState.variables.outlets,
      worldInfoResult.outlets,
    ),
  },
};
```

Merge rule:

- Existing caller-provided `dynamicSlots` content is preserved.
- Activated World Info content is appended after existing slot content with `\n\n`.
- Outlet content from World Info is appended after existing outlet values with `\n\n`.

Use `dynamicSlotsWithWorldInfo` for `renderActiveNodes` and store it in returned `PromptPlan.dynamicSlots`.

Use `initialStateWithOutlets` for macro rendering so `{{outlet::Name}}` resolves during the same render pass.

### Step 3: Combine in-chat sources

Current renderer builds prompt-node in-chat prompts as `inChatPrompts` from active prompt nodes.

Change integration to:

```ts
const combinedInChatPrompts = [
  ...inChatPrompts,
  ...worldInfoResult.inChatPrompts,
];

const inChatResult = historyMessages.length > 0
  ? insertInChatMessages(historyMessages, combinedInChatPrompts)
  : {
      messages: [
        ...inChatMessages,
        ...worldInfoResult.inChatPrompts.map((prompt) => prompt.message),
      ],
      trace: [],
    };
```

Flat fallback keeps prompt-node in-chat messages and appends WI in-chat messages.

### Step 4: Trace integration

Add to `GenerationTrace`:

```ts
worldInfo: worldInfoResult.trace,
```

Update `TraceSummary`:

```ts
worldInfoActivatedCount: plan.trace.worldInfo.activatedEntryIds.length,
worldInfoSkippedCount: plan.trace.worldInfo.skippedEntryIds.length,
worldInfoUsedTokens: plan.trace.worldInfo.usedTokens,
```

Update `TraceArtifact`:

```ts
worldInfo: plan.trace.worldInfo,
```

### Step 5: Renderer integration tests

Create `tests/render-world-info.test.ts`.

Test 1: 夏瑾 before/after slots with Seraphina character book entries.

```ts
it('activates Seraphina world info into 夏瑾 worldInfoBefore/worldInfoAfter marker slots', () => {
  const card = readCharacterCardPng('default_Seraphina.png');
  const seraphinaEntries = characterBookToWorldInfoEntries({
    card,
    sourcePath: 'default_Seraphina.png',
  });
  const eldoria = seraphinaEntries.find((entry) => entry.title === 'eldoria')!;
  const gladeAfter = {
    ...seraphinaEntries.find((entry) => entry.title === 'glade')!,
    id: 'character-card:Seraphina:glade-after',
    position: 'after-char-defs' as const,
  };

  const plan = renderPromptPlan({
    ...xiajinInput(),
    runtimeState: { userName: 'User', charName: 'Seraphina' },
    historyMessages: [msg('user', 'We entered Eldoria and found the glade.')],
    worldInfo: {
      settings: { scanDepth: 1, tokenBudget: 512 },
      entries: [eldoria, gladeAfter],
    },
  });

  expect(plan.dynamicSlots.worldInfoBefore).toContain('Eldoria');
  expect(plan.dynamicSlots.worldInfoAfter).toContain('glade');
  expect(plan.trace.worldInfo.activatedEntryIds).toEqual([
    'character-card:Seraphina:0',
    'character-card:Seraphina:glade-after',
  ]);
});
```

Test 2: @D entries integrate with Phase 3 in-chat insertion.

```ts
it('injects world info @D entries into chat history with depth/order trace', () => { ... });
```

Expected:

- history has 3 messages.
- WI @D entry depth 1 inserts before latest.
- `plan.messages` contains slot `in-chat` with source node ID `world-info:entry-id`.
- `plan.trace.inChatInsertions` includes the WI message source ID.
- `plan.trace.worldInfo.routing` has position `in-chat`.

Test 3: outlet entries resolve in macro rendering.

Use a synthetic bundle with one active prompt containing `{{outlet::facts}}` and a WorldInfo outlet entry with `outletName='facts'`.

Expected:

- rendered message includes outlet content.
- macro trace has operation `outlet` with key `facts`.
- `variablesAfterRender.outlets.facts` includes WI content.

Test 4: Caller dynamic slot content is preserved and WI appends after it.

Expected order:

```txt
Manual content

World info content
```

### Step 6: Verify

```bash
npm test -- tests/render-world-info.test.ts tests/world-info.test.ts tests/trace.test.ts
npm run typecheck
npm test
```

### Step 7: Commit

```bash
jj status
jj commit -m "feat: integrate world info activation into renderer"
```

---

## Task 4: Public Exports, Design Spec, and Full Verification

**Files:**
- Modify: `src/index.ts`
- Modify: `docs/superpowers/specs/2026-05-18-preset2agent-design.md`

### Step 1: Export module

Add to `src/index.ts`:

```ts
export * from './character-card.js';
export * from './world-info.js';
```

Keep `cli.ts` as a CLI entry.

### Step 2: Full verification

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/phase4-plan.json --trace-out .preset2agent/phase4-trace.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```

Shape check:

```bash
node - <<'NODE'
const trace = require('./.preset2agent/phase4-trace.json');
if (trace.summary.activeNodeCount !== 32) throw new Error('active count mismatch');
if (trace.summary.regexScriptCount !== 9) throw new Error('regex count mismatch');
if (trace.summary.worldInfoActivatedCount !== 0) throw new Error('default WI count mismatch');
if (trace.worldInfo.events.length !== 0) throw new Error('default WI events mismatch');
console.log(JSON.stringify({
  activeNodeCount: trace.summary.activeNodeCount,
  regexScriptCount: trace.summary.regexScriptCount,
  worldInfoActivatedCount: trace.summary.worldInfoActivatedCount,
  worldInfoSkippedCount: trace.summary.worldInfoSkippedCount,
  worldInfoUsedTokens: trace.summary.worldInfoUsedTokens,
}, null, 2));
NODE
```

Expected CLI shape without `worldInfo` input:

```json
{
  "activeNodeCount": 32,
  "regexScriptCount": 9,
  "worldInfoActivatedCount": 0,
  "worldInfoSkippedCount": 0,
  "worldInfoUsedTokens": 0
}
```

### Step 3: Marker scan

```bash
python3 - <<'PY'
from pathlib import Path
markers = ['TO' + 'DO', 'TB' + 'D', 'FIX' + 'ME', 'place' + 'holder']
for root in [Path('src'), Path('tests'), Path('docs/superpowers/specs')]:
    for path in root.rglob('*'):
        if path.is_file():
            text = path.read_text(errors='ignore')
            for marker in markers:
                if marker in text:
                    print(f'{path}: contains {marker}')
                    raise SystemExit(1)
print('NO_MARKERS_FOUND')
PY
```

### Step 4: Append design spec result

Append under `## Implementation Results`:

```md
### Phase 4 World Info Activation Trace

Implemented files:

- `src/world-info.ts`
- `src/character-card.ts`
- `tests/character-card.test.ts`
- `tests/world-info.test.ts`
- `tests/render-world-info.test.ts`

Verification commands:

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/phase4-plan.json --trace-out .preset2agent/phase4-trace.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```

Results:

- World Info scan buffer supports scan depth, include names, and extra scan text.
- `default_Seraphina.png` is parsed as the Phase 4 character fixture, and its embedded `Eldoria` character book maps to World Info entries.
- Matcher supports plaintext keys, slash regex keys, constants, and optional filter logic.
- Activation applies deterministic probability and token budget decisions.
- Routing supports before/after character definitions, example slots, Author's Note slots, @D in-chat injection, and outlets.
- Renderer merges activated World Info before macro rendering, so `{{outlet::Name}}` can resolve in the same plan.
- Trace artifact records activation events, routing events, skip reasons, and WI budget usage.
```

### Step 5: Commit

```bash
jj status
jj commit -m "docs: record phase 4 world info results"
```

---

## Subagent Dispatch Structure

Use one senior implementation agent per task:

1. Task 1 senior: character card PNG reader + types + matcher.
2. Task 2 senior: activation + budget + routing.
3. Task 3 senior: renderer + trace integration.
4. Task 4 senior: exports + docs + full verification.

After each senior task:

1. Run a spec compliance review agent.
2. Run a code quality review agent.
3. Mark the corresponding task completed only after both reviews approve.

Each senior prompt must include:

- Allowed files.
- Forbidden files.
- Exact symbols to add.
- Test list.
- Verification commands.
- Commit message.

---

## Acceptance Criteria

Full Phase 4 completion requires:

- `npm run typecheck` passes.
- `npm test` passes.
- `npm run build` passes.
- CLI plan + trace generation passes for 夏瑾.
- Default CLI trace reports zero WI activations and zero WI events.
- `default_Seraphina.png` fixture parsing passes and yields 4 mapped World Info entries.
- Unit tests prove matcher behavior.
- Integration tests prove PromptPlan slot routing, @D insertion, and outlet macro resolution.
- Design spec contains Phase 4 Implementation Results.
- Serena memory records final implementation results.
- `jj status` is clean after final task-state commit.
