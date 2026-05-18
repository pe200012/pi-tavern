# Preset2Agent MVP Static Replay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the first Preset2Agent MVP: parse SillyTavern preset JSON files, resolve effective prompt order from `prompt_order`, render macros, and export a faithful `PromptPlan + Trace` for the 夏瑾 preset.

**Architecture:** The MVP is a TypeScript CLI/library. It separates source parsing (`PresetParser`), profile resolution (`PromptOrderProfile`), macro execution (`MacroRenderer`), prompt plan rendering (`PromptPlanRenderer`), and deterministic budget reporting (`BudgetAllocator`). The compiler preserves raw source modules as-is and records diagnostics for ambiguous input such as duplicate identifiers.

**Tech Stack:** Node.js 20+, TypeScript, Vitest, tsx, npm scripts, Jujutsu (`jj`) for commits.

---

## Scope

This plan implements Phase 1 from `docs/superpowers/specs/2026-05-18-preset2agent-design.md`.

Deliverables:

- TypeScript project scaffold.
- Parser for all three sample preset JSON files.
- Prompt registry that preserves duplicate identifiers.
- Profile selector for `prompt_order`.
- Active node resolver using `prompt_order[].order[].enabled`.
- Macro renderer for `setvar`, `getvar`, `random`, `trim`, comments, `lastusermessage`, `user`, `char`, and `outlet`.
- PromptPlan renderer for relative prompts and in-chat prompt classification.
- Budget report with deterministic approximate token counting.
- CLI to export a PromptPlan JSON file.
- Vitest coverage for counts, profile resolution, macro trace, renderer behavior, and CLI output.

Out-of-scope for this plan:

- Writer model calls.
- Complete World Info scanning.
- Execution of JS helper scripts.
- Provider-specific tokenizers.
- Post-bot state writeback.

---

## File Structure

Create these files:

```txt
package.json
tsconfig.json
vitest.config.ts
src/index.ts
src/types.ts
src/parser.ts
src/profile.ts
src/macro.ts
src/render.ts
src/budget.ts
src/cli.ts
tests/fixtures.ts
tests/parser.test.ts
tests/profile.test.ts
tests/macro.test.ts
tests/render.test.ts
tests/budget.test.ts
tests/cli.test.ts
```

Responsibilities:

| File | Responsibility |
|---|---|
| `src/types.ts` | Shared raw JSON, IR, trace, macro, budget, and PromptPlan types |
| `src/parser.ts` | Convert raw preset JSON into `PresetBundle` with registry, profiles, hooks, and settings |
| `src/profile.ts` | Select prompt order profiles and resolve active nodes |
| `src/macro.ts` | Execute macros and emit `MacroTrace` events |
| `src/render.ts` | Render active nodes into PromptPlan messages and trace |
| `src/budget.ts` | Approximate token counting and budget reporting |
| `src/cli.ts` | Command-line export tool |
| `src/index.ts` | Public exports |
| `tests/fixtures.ts` | Load sample JSON fixtures from project root |

---

## Task 1: Create TypeScript Project Scaffold

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `src/index.ts`

- [ ] **Step 1: Write `package.json`**

```json
{
  "name": "preset2agent",
  "version": "0.1.0",
  "type": "module",
  "private": true,
  "description": "Compile SillyTavern completion presets into agent PromptPlan + Trace artifacts.",
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "preset2agent": "tsx src/cli.ts"
  },
  "devDependencies": {
    "@types/node": "^20.14.10",
    "tsx": "^4.16.2",
    "typescript": "^5.5.3",
    "vitest": "^2.0.4"
  }
}
```

- [ ] **Step 2: Write `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022"],
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "outDir": "dist",
    "rootDir": "."
  },
  "include": ["src/**/*.ts", "tests/**/*.ts", "vitest.config.ts"]
}
```

- [ ] **Step 3: Write `vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
```

- [ ] **Step 4: Write initial `src/index.ts`**

```ts
export {};
```

The file starts empty because feature modules are created in later tasks.

- [ ] **Step 5: Install dependencies**

Run:

```bash
npm install
```

Expected:

```txt
added ... packages
found 0 vulnerabilities
```

The package count can vary by npm version. The command must exit with status 0.

- [ ] **Step 6: Verify scaffold commands**

Run:

```bash
npm run typecheck
npm test
```

Expected:

```txt
> preset2agent@0.1.0 typecheck
> tsc --noEmit

> preset2agent@0.1.0 test
> vitest run

No test files found
```

Vitest exits with status 1 when no tests exist. This is acceptable for this step because tests are created next.

- [ ] **Step 7: Commit scaffold**

```bash
jj status
jj commit -m "chore: add TypeScript project scaffold"
```

---

## Task 2: Define Shared Types and Fixtures

**Files:**
- Create: `src/types.ts`
- Create: `tests/fixtures.ts`
- Test: `tests/parser.test.ts`

- [ ] **Step 1: Write failing parser fixture test**

Create `tests/parser.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { parsePreset } from '../src/parser.js';
import { readSamplePreset, sampleFiles } from './fixtures.js';

describe('parsePreset', () => {
  it('preserves raw prompt counts for all sample presets', () => {
    const cases = [
      { key: 'xiajin', promptCount: 140 },
      { key: 'hana', promptCount: 152 },
      { key: 'duoren', promptCount: 233 },
    ] as const;

    for (const testCase of cases) {
      const raw = readSamplePreset(testCase.key);
      const bundle = parsePreset(raw, { sourcePath: sampleFiles[testCase.key] });
      expect(bundle.promptRegistry.all).toHaveLength(testCase.promptCount);
      expect(bundle.meta.sourcePath).toBe(sampleFiles[testCase.key]);
    }
  });

  it('records duplicate prompt identifiers without dropping source prompts', () => {
    const raw = readSamplePreset('duoren');
    const bundle = parsePreset(raw, { sourcePath: sampleFiles.duoren });

    expect(bundle.promptRegistry.all).toHaveLength(233);
    expect(bundle.promptRegistry.diagnostics).toContainEqual({
      kind: 'duplicate-identifier',
      identifier: 'fc3e1e9f-5f14-49fd-9380-8ac3827f6462',
      sourceIndexes: [208, 230],
    });
  });
});
```

- [ ] **Step 2: Write fixture loader**

Create `tests/fixtures.ts`:

```ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RawPreset } from '../src/types.js';

export const sampleFiles = {
  xiajin: '夏瑾 双鱼座 Beta 0.40.json',
  hana: '【Hana】繁花v3.2.json',
  duoren: '双人成行 V6.1—向斜阳.json',
} as const;

export type SampleKey = keyof typeof sampleFiles;

export function readSamplePreset(key: SampleKey): RawPreset {
  const path = resolve(process.cwd(), sampleFiles[key]);
  return JSON.parse(readFileSync(path, 'utf8')) as RawPreset;
}
```

- [ ] **Step 3: Run test to verify failure**

Run:

```bash
npm test -- tests/parser.test.ts
```

Expected:

```txt
FAIL tests/parser.test.ts
Error: Cannot find module '../src/parser.js'
```

- [ ] **Step 4: Write shared types**

Create `src/types.ts`:

```ts
export type PromptId = string;
export type PromptRole = 'system' | 'user' | 'assistant' | 'model';
export type NormalizedRole = 'system' | 'user' | 'assistant';
export type GenerationType = 'normal' | 'continue' | 'regenerate' | 'swipe' | 'quiet';

export type JsonObject = Record<string, unknown>;

export type RawPreset = JsonObject & {
  prompts?: RawPrompt[];
  prompt_order?: RawPromptOrderProfile[];
  extensions?: RawExtensions;
  temperature?: number;
  top_p?: number;
  top_k?: number;
  openai_max_context?: number;
  openai_max_tokens?: number;
};

export type RawPrompt = JsonObject & {
  identifier?: string;
  name?: string;
  role?: PromptRole;
  content?: string;
  enabled?: boolean;
  marker?: boolean;
  system_prompt?: boolean;
  forbid_overrides?: boolean;
  injection_position?: number;
  injection_depth?: number;
  injection_order?: number;
  injection_trigger?: unknown[];
};

export type RawPromptOrderProfile = JsonObject & {
  character_id?: number;
  order?: RawPromptOrderEntry[];
};

export type RawPromptOrderEntry = JsonObject & {
  identifier?: string;
  enabled?: boolean;
};

export type RawExtensions = JsonObject & {
  regex_scripts?: RawRegexScript[];
  tavern_helper?: {
    scripts?: RawHelperScript[];
    variables?: JsonObject;
  };
  SPreset?: JsonObject;
};

export type RawRegexScript = JsonObject & {
  id?: string;
  scriptName?: string;
  findRegex?: string;
  replaceString?: string;
  placement?: number[];
  disabled?: boolean;
  promptOnly?: boolean;
  markdownOnly?: boolean;
  runOnEdit?: boolean;
};

export type RawHelperScript = JsonObject & {
  type?: string;
  enabled?: boolean;
  name?: string;
  id?: string;
  content?: string;
  button?: unknown;
  data?: unknown;
};

export type PresetMeta = {
  name: string;
  sourcePath: string;
};

export type ModelSettings = {
  temperature?: number;
  topP?: number;
  topK?: number;
  maxContextTokens?: number;
  maxOutputTokens?: number;
};

export type PresetBundle = {
  meta: PresetMeta;
  modelSettings: ModelSettings;
  promptRegistry: PromptRegistry;
  promptOrderProfiles: PromptOrderProfile[];
  runtimeHooks: RuntimeHook[];
  extensionState: JsonObject;
};

export type PromptRegistry = {
  all: PromptNode[];
  byIdentifier: Record<PromptId, PromptNode[]>;
  diagnostics: RegistryDiagnostic[];
};

export type RegistryDiagnostic = {
  kind: 'duplicate-identifier';
  identifier: PromptId;
  sourceIndexes: number[];
};

export type PromptOrderProfile = {
  characterId: number;
  entries: PromptOrderEntry[];
};

export type PromptOrderEntry = {
  identifier: PromptId;
  enabled: boolean;
  sourceIndex: number;
};

export type PromptNode = {
  id: PromptId;
  sourceIndex: number;
  name: string;
  identifier: PromptId;
  role: PromptRole;
  content: string;
  enabled?: boolean;
  marker: boolean;
  systemPrompt: boolean;
  forbidOverrides: boolean;
  injection: PromptInjection;
  tags: string[];
  source: 'preset-prompt' | 'dynamic-slot' | 'extension-prompt';
  raw: RawPrompt;
};

export type PromptInjection =
  | {
      mode: 'relative';
      position: 0;
      depth: number;
      order: number;
    }
  | {
      mode: 'in-chat';
      position: 1;
      depth: number;
      order: number;
    };

export type RuntimeHook = RegexScriptHook | HelperScriptHook;

export type RegexScriptHook = {
  kind: 'regex-script';
  id: string;
  name: string;
  enabled: boolean;
  placement: number[];
  promptOnly: boolean;
  markdownOnly: boolean;
  raw: RawRegexScript;
};

export type HelperScriptHook = {
  kind: 'helper-script';
  id: string;
  name: string;
  enabled: boolean;
  scriptType: string;
  contentLength: number;
  raw: RawHelperScript;
};

export type VariableStore = {
  local: Record<string, string>;
  global: Record<string, string>;
  outlets: Record<string, string>;
};

export type RuntimeState = {
  variables: VariableStore;
  latestUserMessage: string;
  userName: string;
  charName: string;
  seed: number;
};

export type ActivePromptNode = {
  node: PromptNode;
  orderIndex: number;
  enabledBy: 'prompt_order' | 'prompt-node';
  diagnostics: string[];
};

export type DynamicPromptSlots = Partial<Record<string, string>> & {
  chatHistory?: string;
  worldInfoBefore?: string;
  worldInfoAfter?: string;
  dialogueExamples?: string;
};

export type MacroTrace = {
  nodeId: PromptId;
  macro: string;
  operation: 'setvar' | 'getvar' | 'random' | 'trim' | 'comment' | 'template' | 'outlet' | 'unknown';
  key?: string;
  valueBefore?: string;
  valueAfter?: string;
  renderedText?: string;
};

export type RenderedNode = {
  activeNode: ActivePromptNode;
  renderedContent: string;
  macroTrace: MacroTrace[];
};

export type PromptMessage = {
  role: NormalizedRole;
  content: string;
  sourceNodeIds: PromptId[];
  slot: 'relative' | 'in-chat';
};

export type BudgetReport = {
  maxContextTokens: number;
  responseReserveTokens: number;
  availableForPrompt: number;
  usedTokens: number;
  tokenCounter: 'approx-chars-div-4';
  messageReports: Array<{
    index: number;
    role: NormalizedRole;
    tokens: number;
    included: boolean;
  }>;
};

export type GenerationTrace = {
  activeNodeIds: PromptId[];
  registryDiagnostics: RegistryDiagnostic[];
  macroTrace: MacroTrace[];
  hookSummary: Array<{ kind: RuntimeHook['kind']; name: string; enabled: boolean }>;
  budget: BudgetReport;
};

export type PromptPlan = {
  meta: {
    presetName: string;
    profileId: number;
    generationType: GenerationType;
  };
  messages: PromptMessage[];
  activeNodes: ActivePromptNode[];
  dynamicSlots: DynamicPromptSlots;
  variablesAfterRender: VariableStore;
  budget: BudgetReport;
  trace: GenerationTrace;
};
```

- [ ] **Step 5: Write parser shell**

Create `src/parser.ts`:

```ts
import type {
  HelperScriptHook,
  JsonObject,
  ModelSettings,
  PresetBundle,
  PresetMeta,
  PromptInjection,
  PromptNode,
  PromptOrderEntry,
  PromptOrderProfile,
  PromptRegistry,
  RawExtensions,
  RawHelperScript,
  RawPreset,
  RawPrompt,
  RawPromptOrderProfile,
  RawRegexScript,
  RegexScriptHook,
  RegistryDiagnostic,
  RuntimeHook,
} from './types.js';

export type ParsePresetOptions = {
  sourcePath: string;
};

export function parsePreset(raw: RawPreset, options: ParsePresetOptions): PresetBundle {
  const prompts = raw.prompts ?? [];
  const nodes = prompts.map((prompt, index) => toPromptNode(prompt, index));

  return {
    meta: toPresetMeta(options.sourcePath),
    modelSettings: toModelSettings(raw),
    promptRegistry: toPromptRegistry(nodes),
    promptOrderProfiles: (raw.prompt_order ?? []).map(toPromptOrderProfile),
    runtimeHooks: toRuntimeHooks(raw.extensions),
    extensionState: (raw.extensions ?? {}) as JsonObject,
  };
}

function toPresetMeta(sourcePath: string): PresetMeta {
  return {
    name: sourcePath.replace(/\.json$/u, ''),
    sourcePath,
  };
}

function toModelSettings(raw: RawPreset): ModelSettings {
  return {
    temperature: raw.temperature,
    topP: raw.top_p,
    topK: raw.top_k,
    maxContextTokens: raw.openai_max_context,
    maxOutputTokens: raw.openai_max_tokens,
  };
}

function toPromptNode(prompt: RawPrompt, sourceIndex: number): PromptNode {
  const identifier = prompt.identifier ?? `__missing_identifier_${sourceIndex}`;
  const position = prompt.injection_position ?? 0;
  const depth = prompt.injection_depth ?? 0;
  const order = prompt.injection_order ?? 0;
  const injection: PromptInjection = position === 1
    ? { mode: 'in-chat', position: 1, depth, order }
    : { mode: 'relative', position: 0, depth, order };

  return {
    id: identifier,
    sourceIndex,
    name: prompt.name ?? identifier,
    identifier,
    role: prompt.role ?? 'system',
    content: prompt.content ?? '',
    enabled: prompt.enabled,
    marker: prompt.marker ?? false,
    systemPrompt: prompt.system_prompt ?? false,
    forbidOverrides: prompt.forbid_overrides ?? false,
    injection,
    tags: inferTags(prompt.name ?? ''),
    source: 'preset-prompt',
    raw: prompt,
  };
}

function inferTags(name: string): string[] {
  const tags: string[] = [];
  const match = name.match(/^\p{Extended_Pictographic}/u);
  if (match?.[0]) tags.push(match[0]);
  if (/World Info/u.test(name)) tags.push('world-info-slot');
  if (/Chat History/u.test(name)) tags.push('chat-history-slot');
  if (/Char/u.test(name)) tags.push('character-slot');
  return tags;
}

function toPromptRegistry(nodes: PromptNode[]): PromptRegistry {
  const byIdentifier: Record<string, PromptNode[]> = {};
  for (const node of nodes) {
    byIdentifier[node.identifier] ??= [];
    byIdentifier[node.identifier].push(node);
  }

  const diagnostics: RegistryDiagnostic[] = Object.entries(byIdentifier)
    .filter(([, matches]) => matches.length > 1)
    .map(([identifier, matches]) => ({
      kind: 'duplicate-identifier' as const,
      identifier,
      sourceIndexes: matches.map((node) => node.sourceIndex),
    }));

  return { all: nodes, byIdentifier, diagnostics };
}

function toPromptOrderProfile(profile: RawPromptOrderProfile): PromptOrderProfile {
  const entries: PromptOrderEntry[] = (profile.order ?? [])
    .filter((entry) => typeof entry.identifier === 'string')
    .map((entry, sourceIndex) => ({
      identifier: entry.identifier as string,
      enabled: entry.enabled ?? false,
      sourceIndex,
    }));

  return {
    characterId: profile.character_id ?? 0,
    entries,
  };
}

function toRuntimeHooks(extensions: RawExtensions | undefined): RuntimeHook[] {
  const regexHooks = (extensions?.regex_scripts ?? []).map(toRegexScriptHook);
  const helperHooks = (extensions?.tavern_helper?.scripts ?? []).map(toHelperScriptHook);
  return [...regexHooks, ...helperHooks];
}

function toRegexScriptHook(script: RawRegexScript, index: number): RegexScriptHook {
  return {
    kind: 'regex-script',
    id: script.id ?? `regex_${index}`,
    name: script.scriptName ?? `Regex Script ${index}`,
    enabled: !(script.disabled ?? false),
    placement: script.placement ?? [],
    promptOnly: script.promptOnly ?? false,
    markdownOnly: script.markdownOnly ?? false,
    raw: script,
  };
}

function toHelperScriptHook(script: RawHelperScript, index: number): HelperScriptHook {
  return {
    kind: 'helper-script',
    id: script.id ?? `helper_${index}`,
    name: script.name ?? `Helper Script ${index}`,
    enabled: script.enabled ?? false,
    scriptType: script.type ?? 'script',
    contentLength: script.content?.length ?? 0,
    raw: script,
  };
}
```

- [ ] **Step 6: Run parser tests**

Run:

```bash
npm test -- tests/parser.test.ts
```

Expected:

```txt
PASS tests/parser.test.ts
```

- [ ] **Step 7: Commit types and parser**

```bash
jj status
jj commit -m "feat: parse preset registry and hooks"
```

---

## Task 3: Resolve Prompt Order Profiles and Active Nodes

**Files:**
- Create: `src/profile.ts`
- Test: `tests/profile.test.ts`

- [ ] **Step 1: Write failing profile tests**

Create `tests/profile.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { parsePreset } from '../src/parser.js';
import { resolveActiveNodes, selectPromptOrderProfile } from '../src/profile.js';
import { readSamplePreset, sampleFiles } from './fixtures.js';

function parseSample(key: keyof typeof sampleFiles) {
  return parsePreset(readSamplePreset(key), { sourcePath: sampleFiles[key] });
}

describe('selectPromptOrderProfile', () => {
  it('selects requested profile when present', () => {
    const bundle = parseSample('xiajin');
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, { characterId: 100001 });
    expect(profile.characterId).toBe(100001);
  });

  it('selects the richest non-default profile by default', () => {
    const bundle = parseSample('hana');
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles);
    expect(profile.characterId).toBe(100001);
  });
});

describe('resolveActiveNodes', () => {
  it('matches expected active prompt counts for selected profile 100001', () => {
    const cases = [
      { key: 'xiajin', active: 32, inChat: 0 },
      { key: 'hana', active: 77, inChat: 0 },
      { key: 'duoren', active: 76, inChat: 1 },
    ] as const;

    for (const testCase of cases) {
      const bundle = parseSample(testCase.key);
      const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, { characterId: 100001 });
      const active = resolveActiveNodes(bundle.promptRegistry, profile);
      const inChat = active.filter((entry) => entry.node.injection.mode === 'in-chat');

      expect(active).toHaveLength(testCase.active);
      expect(inChat).toHaveLength(testCase.inChat);
    }
  });

  it('records duplicate identifier diagnostics on ambiguous resolution', () => {
    const bundle = parseSample('duoren');
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, { characterId: 100001 });
    const active = resolveActiveNodes(bundle.promptRegistry, profile);
    const ambiguous = active.find((entry) => entry.diagnostics.includes('duplicate-identifier'));

    expect(ambiguous).toBeUndefined();
  });
});
```

The duplicate prompt in 双人成行 is inactive in profile `100001`, so no active node carries the duplicate diagnostic in this fixture.

- [ ] **Step 2: Run test to verify failure**

Run:

```bash
npm test -- tests/profile.test.ts
```

Expected:

```txt
FAIL tests/profile.test.ts
Error: Cannot find module '../src/profile.js'
```

- [ ] **Step 3: Implement profile resolution**

Create `src/profile.ts`:

```ts
import type {
  ActivePromptNode,
  PromptOrderProfile,
  PromptRegistry,
} from './types.js';

export type SelectPromptOrderProfileOptions = {
  characterId?: number;
};

export function selectPromptOrderProfile(
  profiles: PromptOrderProfile[],
  options: SelectPromptOrderProfileOptions = {},
): PromptOrderProfile {
  if (profiles.length === 0) {
    throw new Error('Preset contains no prompt_order profiles.');
  }

  if (options.characterId !== undefined) {
    const exact = profiles.find((profile) => profile.characterId === options.characterId);
    if (exact) return exact;
    throw new Error(`Prompt order profile ${options.characterId} was not found.`);
  }

  return [...profiles].sort((left, right) => {
    const leftDefaultPenalty = left.characterId === 100000 ? 1 : 0;
    const rightDefaultPenalty = right.characterId === 100000 ? 1 : 0;
    if (leftDefaultPenalty !== rightDefaultPenalty) return leftDefaultPenalty - rightDefaultPenalty;
    return right.entries.length - left.entries.length;
  })[0]!;
}

export function resolveActiveNodes(
  registry: PromptRegistry,
  profile: PromptOrderProfile,
): ActivePromptNode[] {
  return profile.entries.flatMap((entry, orderIndex) => {
    if (!entry.enabled) return [];

    const candidates = registry.byIdentifier[entry.identifier] ?? [];
    const node = candidates[0];
    if (node === undefined) return [];

    return [{
      node,
      orderIndex,
      enabledBy: 'prompt_order' as const,
      diagnostics: candidates.length > 1 ? ['duplicate-identifier'] : [],
    }];
  });
}
```

- [ ] **Step 4: Run profile tests**

Run:

```bash
npm test -- tests/profile.test.ts
```

Expected:

```txt
PASS tests/profile.test.ts
```

- [ ] **Step 5: Run parser and profile tests together**

Run:

```bash
npm test -- tests/parser.test.ts tests/profile.test.ts
```

Expected:

```txt
PASS tests/parser.test.ts
PASS tests/profile.test.ts
```

- [ ] **Step 6: Commit profile resolver**

```bash
jj status
jj commit -m "feat: resolve active prompt order profiles"
```

---

## Task 4: Implement Macro Renderer and Trace

**Files:**
- Create: `src/macro.ts`
- Test: `tests/macro.test.ts`

- [ ] **Step 1: Write failing macro tests**

Create `tests/macro.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDefaultRuntimeState, renderMacros } from '../src/macro.js';

describe('renderMacros', () => {
  it('executes setvar and getvar in order', () => {
    const state = createDefaultRuntimeState({ latestUserMessage: '本轮输入' });
    const result = renderMacros({
      nodeId: 'node-1',
      content: '{{setvar::wordsCloud::不少于1000}}{{trim}}剧情{{getvar::wordsCloud}}字。',
      state,
    });

    expect(result.text).toBe('剧情不少于1000字。');
    expect(result.state.variables.local.wordsCloud).toBe('不少于1000');
    expect(result.trace.map((event) => event.operation)).toEqual(['setvar', 'trim', 'getvar']);
  });

  it('renders template macros', () => {
    const state = createDefaultRuntimeState({
      latestUserMessage: '请扩写这一幕',
      userName: 'User',
      charName: 'Haruki',
    });

    const result = renderMacros({
      nodeId: 'node-2',
      content: '{{char}} 收到 {{user}} 的输入：{{lastusermessage}}',
      state,
    });

    expect(result.text).toBe('Haruki 收到 User 的输入：请扩写这一幕');
    expect(result.trace.map((event) => event.operation)).toEqual(['template', 'template', 'template']);
  });

  it('uses deterministic random selection with seed', () => {
    const state = createDefaultRuntimeState({ seed: 1 });
    const result = renderMacros({
      nodeId: 'node-3',
      content: '{{random::甲,乙,丙}}',
      state,
    });

    expect(['甲', '乙', '丙']).toContain(result.text);
    expect(result.trace).toHaveLength(1);
    expect(result.trace[0]?.operation).toBe('random');
  });

  it('renders comments as empty strings', () => {
    const state = createDefaultRuntimeState();
    const result = renderMacros({
      nodeId: 'node-4',
      content: 'A{{// comment}}B',
      state,
    });

    expect(result.text).toBe('AB');
    expect(result.trace[0]).toMatchObject({ operation: 'comment' });
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run:

```bash
npm test -- tests/macro.test.ts
```

Expected:

```txt
FAIL tests/macro.test.ts
Error: Cannot find module '../src/macro.js'
```

- [ ] **Step 3: Implement macro renderer**

Create `src/macro.ts`:

```ts
import type { MacroTrace, RuntimeState, VariableStore } from './types.js';

export type CreateRuntimeStateOptions = Partial<{
  latestUserMessage: string;
  userName: string;
  charName: string;
  seed: number;
  variables: VariableStore;
}>;

export type RenderMacrosInput = {
  nodeId: string;
  content: string;
  state: RuntimeState;
};

export type RenderMacrosOutput = {
  text: string;
  state: RuntimeState;
  trace: MacroTrace[];
};

export function createDefaultRuntimeState(options: CreateRuntimeStateOptions = {}): RuntimeState {
  return {
    latestUserMessage: options.latestUserMessage ?? '',
    userName: options.userName ?? 'User',
    charName: options.charName ?? 'Assistant',
    seed: options.seed ?? 1,
    variables: options.variables ?? { local: {}, global: {}, outlets: {} },
  };
}

export function renderMacros(input: RenderMacrosInput): RenderMacrosOutput {
  const trace: MacroTrace[] = [];
  let state = cloneState(input.state);
  let trimResult = false;

  const text = input.content.replace(/\{\{([\s\S]*?)\}\}/gu, (macro: string, body: string) => {
    const rendered = executeMacro({ nodeId: input.nodeId, macro, body, state });
    state = rendered.state;
    trace.push(rendered.trace);
    if (rendered.trace.operation === 'trim') trimResult = true;
    return rendered.text;
  });

  return {
    text: trimResult ? text.trim() : text,
    state,
    trace,
  };
}

function executeMacro(input: {
  nodeId: string;
  macro: string;
  body: string;
  state: RuntimeState;
}): { text: string; state: RuntimeState; trace: MacroTrace } {
  const body = input.body;

  if (body.startsWith('//')) {
    return traced(input, 'comment', '', input.state);
  }

  if (body === 'trim') {
    return traced(input, 'trim', '', input.state);
  }

  if (body.startsWith('setvar::')) {
    const { key, value } = splitKeyValue(body, 'setvar::');
    const nextState = cloneState(input.state);
    const valueBefore = nextState.variables.local[key] ?? '';
    nextState.variables.local[key] = value;
    return {
      text: '',
      state: nextState,
      trace: {
        nodeId: input.nodeId,
        macro: input.macro,
        operation: 'setvar',
        key,
        valueBefore,
        valueAfter: value,
      },
    };
  }

  if (body.startsWith('getvar::')) {
    const key = body.slice('getvar::'.length);
    const value = input.state.variables.local[key] ?? '';
    return {
      text: value,
      state: input.state,
      trace: {
        nodeId: input.nodeId,
        macro: input.macro,
        operation: 'getvar',
        key,
        renderedText: value,
      },
    };
  }

  if (body.startsWith('random::')) {
    const choices = body.slice('random::'.length).split(',');
    const index = seededIndex(input.state.seed, choices.length);
    const value = choices[index] ?? '';
    return traced(input, 'random', value, input.state);
  }

  if (body.startsWith('outlet::')) {
    const key = body.slice('outlet::'.length);
    const value = input.state.variables.outlets[key] ?? '';
    return {
      text: value,
      state: input.state,
      trace: {
        nodeId: input.nodeId,
        macro: input.macro,
        operation: 'outlet',
        key,
        renderedText: value,
      },
    };
  }

  const templateValue = renderTemplateMacro(body, input.state);
  if (templateValue !== undefined) {
    return traced(input, 'template', templateValue, input.state);
  }

  return traced(input, 'unknown', input.macro, input.state);
}

function splitKeyValue(body: string, prefix: string): { key: string; value: string } {
  const rest = body.slice(prefix.length);
  const separator = rest.indexOf('::');
  if (separator === -1) return { key: rest, value: '' };
  return {
    key: rest.slice(0, separator),
    value: rest.slice(separator + 2),
  };
}

function renderTemplateMacro(body: string, state: RuntimeState): string | undefined {
  if (body === 'user') return state.userName;
  if (body === 'char') return state.charName;
  if (body === 'lastusermessage') return state.latestUserMessage;
  return undefined;
}

function seededIndex(seed: number, length: number): number {
  if (length <= 0) return 0;
  const x = Math.sin(seed) * 10000;
  return Math.floor((x - Math.floor(x)) * length);
}

function traced(
  input: { nodeId: string; macro: string },
  operation: MacroTrace['operation'],
  text: string,
  state: RuntimeState,
): { text: string; state: RuntimeState; trace: MacroTrace } {
  return {
    text,
    state,
    trace: {
      nodeId: input.nodeId,
      macro: input.macro,
      operation,
      renderedText: text,
    },
  };
}

function cloneState(state: RuntimeState): RuntimeState {
  return {
    latestUserMessage: state.latestUserMessage,
    userName: state.userName,
    charName: state.charName,
    seed: state.seed,
    variables: {
      local: { ...state.variables.local },
      global: { ...state.variables.global },
      outlets: { ...state.variables.outlets },
    },
  };
}
```

- [ ] **Step 4: Run macro tests**

Run:

```bash
npm test -- tests/macro.test.ts
```

Expected:

```txt
PASS tests/macro.test.ts
```

- [ ] **Step 5: Commit macro renderer**

```bash
jj status
jj commit -m "feat: render preset macros with trace"
```

---

## Task 5: Render PromptPlan

**Files:**
- Create: `src/render.ts`
- Test: `tests/render.test.ts`

- [ ] **Step 1: Write failing render tests**

Create `tests/render.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDefaultRuntimeState } from '../src/macro.js';
import { parsePreset } from '../src/parser.js';
import { selectPromptOrderProfile } from '../src/profile.js';
import { renderPromptPlan } from '../src/render.js';
import { readSamplePreset, sampleFiles } from './fixtures.js';

describe('renderPromptPlan', () => {
  it('renders 夏瑾 profile 100001 into PromptPlan + Trace', () => {
    const bundle = parsePreset(readSamplePreset('xiajin'), { sourcePath: sampleFiles.xiajin });
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, { characterId: 100001 });
    const plan = renderPromptPlan({
      bundle,
      profile,
      state: createDefaultRuntimeState({ latestUserMessage: '请扩写这一段。', charName: 'Haruki' }),
      dynamicSlots: {
        personaDescription: '<User Persona>',
        charDescription: '<Character Description>',
        charPersonality: '<Character Personality>',
        scenario: '<Scenario>',
        worldInfoBefore: '<World Before>',
        worldInfoAfter: '<World After>',
        dialogueExamples: '<Examples>',
        chatHistory: '<History>',
      },
      generationType: 'normal',
    });

    expect(plan.meta.profileId).toBe(100001);
    expect(plan.activeNodes).toHaveLength(32);
    expect(plan.trace.activeNodeIds).toHaveLength(32);
    expect(plan.messages.length).toBeGreaterThan(0);
    expect(plan.trace.macroTrace.some((event) => event.operation === 'setvar')).toBe(true);
    expect(plan.variablesAfterRender.local.wordsCloud).toBe('不少于1000');
  });

  it('classifies active in-chat prompts for 双人成行', () => {
    const bundle = parsePreset(readSamplePreset('duoren'), { sourcePath: sampleFiles.duoren });
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, { characterId: 100001 });
    const plan = renderPromptPlan({
      bundle,
      profile,
      state: createDefaultRuntimeState(),
      dynamicSlots: {},
      generationType: 'normal',
    });

    expect(plan.activeNodes).toHaveLength(76);
    expect(plan.messages.filter((message) => message.slot === 'in-chat')).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run:

```bash
npm test -- tests/render.test.ts
```

Expected:

```txt
FAIL tests/render.test.ts
Error: Cannot find module '../src/render.js'
```

- [ ] **Step 3: Implement PromptPlan renderer**

Create `src/render.ts`:

```ts
import { allocateBudget } from './budget.js';
import { renderMacros } from './macro.js';
import { resolveActiveNodes } from './profile.js';
import type {
  ActivePromptNode,
  DynamicPromptSlots,
  GenerationType,
  MacroTrace,
  NormalizedRole,
  PresetBundle,
  PromptMessage,
  PromptOrderProfile,
  PromptPlan,
  RenderedNode,
  RuntimeState,
} from './types.js';

export type RenderPromptPlanInput = {
  bundle: PresetBundle;
  profile: PromptOrderProfile;
  state: RuntimeState;
  dynamicSlots: DynamicPromptSlots;
  generationType: GenerationType;
};

export function renderPromptPlan(input: RenderPromptPlanInput): PromptPlan {
  const activeNodes = resolveActiveNodes(input.bundle.promptRegistry, input.profile);
  const rendered = renderActiveNodes(activeNodes, input.state, input.dynamicSlots);
  const messages = rendered.map(toPromptMessage).filter((message) => message.content.length > 0);
  const budget = allocateBudget(messages, {
    maxContextTokens: input.bundle.modelSettings.maxContextTokens ?? 200000,
    responseReserveTokens: input.bundle.modelSettings.maxOutputTokens ?? 4096,
  });
  const macroTrace = rendered.flatMap((node) => node.macroTrace);

  return {
    meta: {
      presetName: input.bundle.meta.name,
      profileId: input.profile.characterId,
      generationType: input.generationType,
    },
    messages,
    activeNodes,
    dynamicSlots: input.dynamicSlots,
    variablesAfterRender: rendered.at(-1)?.macroTrace ? collectFinalState(input.state, rendered) : input.state.variables,
    budget,
    trace: {
      activeNodeIds: activeNodes.map((entry) => entry.node.id),
      registryDiagnostics: input.bundle.promptRegistry.diagnostics,
      macroTrace,
      hookSummary: input.bundle.runtimeHooks.map((hook) => ({
        kind: hook.kind,
        name: hook.name,
        enabled: hook.enabled,
      })),
      budget,
    },
  };
}

function renderActiveNodes(
  activeNodes: ActivePromptNode[],
  initialState: RuntimeState,
  dynamicSlots: DynamicPromptSlots,
): RenderedNode[] {
  const rendered: RenderedNode[] = [];
  let state = initialState;

  for (const activeNode of activeNodes) {
    const content = resolveNodeContent(activeNode, dynamicSlots);
    const result = renderMacros({
      nodeId: activeNode.node.id,
      content,
      state,
    });
    state = result.state;
    rendered.push({
      activeNode,
      renderedContent: result.text,
      macroTrace: result.trace,
    });
  }

  return rendered;
}

function resolveNodeContent(activeNode: ActivePromptNode, dynamicSlots: DynamicPromptSlots): string {
  const identifier = activeNode.node.identifier;
  if (activeNode.node.marker && dynamicSlots[identifier] !== undefined) {
    return dynamicSlots[identifier] ?? '';
  }
  return activeNode.node.content;
}

function toPromptMessage(rendered: RenderedNode): PromptMessage {
  return {
    role: normalizeRole(rendered.activeNode.node.role),
    content: rendered.renderedContent,
    sourceNodeIds: [rendered.activeNode.node.id],
    slot: rendered.activeNode.node.injection.mode,
  };
}

function normalizeRole(role: string): NormalizedRole {
  if (role === 'assistant' || role === 'model') return 'assistant';
  if (role === 'user') return 'user';
  return 'system';
}

function collectFinalState(initialState: RuntimeState, rendered: RenderedNode[]): RuntimeState['variables'] {
  const setEvents: MacroTrace[] = rendered.flatMap((node) => node.macroTrace)
    .filter((event) => event.operation === 'setvar');
  const local = { ...initialState.variables.local };
  for (const event of setEvents) {
    if (event.key !== undefined && event.valueAfter !== undefined) {
      local[event.key] = event.valueAfter;
    }
  }
  return {
    local,
    global: { ...initialState.variables.global },
    outlets: { ...initialState.variables.outlets },
  };
}
```

- [ ] **Step 4: Add temporary budget module used by renderer**

Create `src/budget.ts`:

```ts
import type { BudgetReport, PromptMessage } from './types.js';

export type AllocateBudgetOptions = {
  maxContextTokens: number;
  responseReserveTokens: number;
};

export function allocateBudget(
  messages: PromptMessage[],
  options: AllocateBudgetOptions,
): BudgetReport {
  const availableForPrompt = Math.max(0, options.maxContextTokens - options.responseReserveTokens);
  let usedTokens = 0;

  const messageReports = messages.map((message, index) => {
    const tokens = approximateTokenCount(message.content);
    const included = usedTokens + tokens <= availableForPrompt;
    if (included) usedTokens += tokens;
    return {
      index,
      role: message.role,
      tokens,
      included,
    };
  });

  return {
    maxContextTokens: options.maxContextTokens,
    responseReserveTokens: options.responseReserveTokens,
    availableForPrompt,
    usedTokens,
    tokenCounter: 'approx-chars-div-4',
    messageReports,
  };
}

export function approximateTokenCount(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}
```

- [ ] **Step 5: Run render tests**

Run:

```bash
npm test -- tests/render.test.ts
```

Expected:

```txt
PASS tests/render.test.ts
```

- [ ] **Step 6: Run typecheck**

Run:

```bash
npm run typecheck
```

Expected:

```txt
> preset2agent@0.1.0 typecheck
> tsc --noEmit
```

- [ ] **Step 7: Commit renderer**

```bash
jj status
jj commit -m "feat: render prompt plans from active profiles"
```

---

## Task 6: Test Budget Allocator Explicitly

**Files:**
- Modify: `src/budget.ts`
- Test: `tests/budget.test.ts`

- [ ] **Step 1: Write budget tests**

Create `tests/budget.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { allocateBudget, approximateTokenCount } from '../src/budget.js';
import type { PromptMessage } from '../src/types.js';

describe('approximateTokenCount', () => {
  it('uses deterministic chars divided by four estimate', () => {
    expect(approximateTokenCount('1234')).toBe(1);
    expect(approximateTokenCount('12345')).toBe(2);
    expect(approximateTokenCount('')).toBe(1);
  });
});

describe('allocateBudget', () => {
  it('marks messages beyond available prompt budget as excluded', () => {
    const messages: PromptMessage[] = [
      { role: 'system', content: '12345678', sourceNodeIds: ['a'], slot: 'relative' },
      { role: 'user', content: '12345678', sourceNodeIds: ['b'], slot: 'relative' },
    ];

    const report = allocateBudget(messages, {
      maxContextTokens: 5,
      responseReserveTokens: 2,
    });

    expect(report.availableForPrompt).toBe(3);
    expect(report.messageReports.map((item) => item.included)).toEqual([true, false]);
    expect(report.usedTokens).toBe(2);
  });
});
```

- [ ] **Step 2: Run budget tests**

Run:

```bash
npm test -- tests/budget.test.ts
```

Expected:

```txt
PASS tests/budget.test.ts
```

- [ ] **Step 3: Run render and budget tests together**

Run:

```bash
npm test -- tests/render.test.ts tests/budget.test.ts
```

Expected:

```txt
PASS tests/render.test.ts
PASS tests/budget.test.ts
```

- [ ] **Step 4: Commit budget coverage**

```bash
jj status
jj commit -m "test: cover deterministic budget reporting"
```

---

## Task 7: Add CLI Export

**Files:**
- Create: `src/cli.ts`
- Test: `tests/cli.test.ts`

- [ ] **Step 1: Write CLI tests**

Create `tests/cli.test.ts`:

```ts
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { sampleFiles } from './fixtures.js';

describe('preset2agent CLI', () => {
  it('exports a PromptPlan JSON file for 夏瑾', () => {
    const dir = mkdtempSync(join(tmpdir(), 'preset2agent-'));
    const out = join(dir, 'plan.json');

    try {
      execFileSync('npx', [
        'tsx',
        'src/cli.ts',
        '--preset',
        sampleFiles.xiajin,
        '--profile',
        '100001',
        '--out',
        out,
        '--latest-user-message',
        '请扩写这一幕。',
        '--char',
        'Haruki',
        '--user',
        'User',
      ], { cwd: process.cwd(), stdio: 'pipe' });

      const json = JSON.parse(readFileSync(out, 'utf8')) as {
        meta: { profileId: number };
        activeNodes: unknown[];
        trace: { macroTrace: unknown[] };
      };

      expect(json.meta.profileId).toBe(100001);
      expect(json.activeNodes).toHaveLength(32);
      expect(json.trace.macroTrace.length).toBeGreaterThan(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
```

- [ ] **Step 2: Run CLI test to verify failure**

Run:

```bash
npm test -- tests/cli.test.ts
```

Expected:

```txt
FAIL tests/cli.test.ts
Error: Cannot find module './cli.ts'
```

- [ ] **Step 3: Implement CLI**

Create `src/cli.ts`:

```ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createDefaultRuntimeState } from './macro.js';
import { parsePreset } from './parser.js';
import { selectPromptOrderProfile } from './profile.js';
import { renderPromptPlan } from './render.js';
import type { DynamicPromptSlots, RawPreset } from './types.js';

type CliArgs = {
  preset: string;
  profile?: number;
  out: string;
  latestUserMessage: string;
  userName: string;
  charName: string;
};

export function main(argv: string[]): void {
  const args = parseArgs(argv);
  const presetPath = resolve(process.cwd(), args.preset);
  const raw = JSON.parse(readFileSync(presetPath, 'utf8')) as RawPreset;
  const bundle = parsePreset(raw, { sourcePath: args.preset });
  const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, { characterId: args.profile });
  const state = createDefaultRuntimeState({
    latestUserMessage: args.latestUserMessage,
    userName: args.userName,
    charName: args.charName,
  });
  const dynamicSlots: DynamicPromptSlots = {};

  const plan = renderPromptPlan({
    bundle,
    profile,
    state,
    dynamicSlots,
    generationType: 'normal',
  });

  const outPath = resolve(process.cwd(), args.out);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
}

function parseArgs(argv: string[]): CliArgs {
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (key === undefined || value === undefined || !key.startsWith('--')) {
      throw new Error(`Invalid CLI arguments: ${argv.join(' ')}`);
    }
    values.set(key.slice(2), value);
  }

  const preset = required(values, 'preset');
  const out = required(values, 'out');
  const profileValue = values.get('profile');

  return {
    preset,
    out,
    ...(profileValue === undefined ? {} : { profile: Number(profileValue) }),
    latestUserMessage: values.get('latest-user-message') ?? '',
    userName: values.get('user') ?? 'User',
    charName: values.get('char') ?? 'Assistant',
  };
}

function required(values: Map<string, string>, key: string): string {
  const value = values.get(key);
  if (value === undefined || value.length === 0) {
    throw new Error(`Missing required argument --${key}`);
  }
  return value;
}

main(process.argv.slice(2));
```

- [ ] **Step 4: Run CLI test**

Run:

```bash
npm test -- tests/cli.test.ts
```

Expected:

```txt
PASS tests/cli.test.ts
```

- [ ] **Step 5: Run CLI manually**

Run:

```bash
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/xiajin-plan.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```

Expected:

```txt
.preset2agent/xiajin-plan.json is created
```

Verify:

```bash
node -e "const p=require('./.preset2agent/xiajin-plan.json'); console.log(p.meta.profileId, p.activeNodes.length)"
```

Expected:

```txt
100001 32
```

- [ ] **Step 6: Commit CLI**

```bash
jj status
jj commit -m "feat: export prompt plans from CLI"
```

---

## Task 8: Final Verification and Documentation Update

**Files:**
- Modify: `docs/superpowers/specs/2026-05-18-preset2agent-design.md`
- Create: `docs/superpowers/plans/2026-05-18-preset2agent-mvp-static-replay.md` already exists from this plan

- [ ] **Step 1: Update public exports**

Replace `src/index.ts` with:

```ts
export * from './types.js';
export * from './parser.js';
export * from './profile.js';
export * from './macro.js';
export * from './render.js';
export * from './budget.js';
```

- [ ] **Step 2: Run full verification**

Run:

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/xiajin-plan.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```

Expected:

```txt
> preset2agent@0.1.0 typecheck
> tsc --noEmit

> preset2agent@0.1.0 test
> vitest run

PASS tests/parser.test.ts
PASS tests/profile.test.ts
PASS tests/macro.test.ts
PASS tests/render.test.ts
PASS tests/budget.test.ts
PASS tests/cli.test.ts

> preset2agent@0.1.0 build
> tsc -p tsconfig.json
```

The CLI command creates `.preset2agent/xiajin-plan.json`.

- [ ] **Step 3: Verify exported plan shape**

Run:

```bash
node - <<'NODE'
const plan = require('./.preset2agent/xiajin-plan.json');
if (plan.meta.profileId !== 100001) throw new Error('profileId mismatch');
if (plan.activeNodes.length !== 32) throw new Error('active node count mismatch');
if (plan.trace.macroTrace.length < 11) throw new Error('macro trace count is too low');
if (plan.variablesAfterRender.local.wordsCloud !== '不少于1000') throw new Error('wordsCloud mismatch');
console.log(JSON.stringify({
  profileId: plan.meta.profileId,
  activeNodes: plan.activeNodes.length,
  messages: plan.messages.length,
  macroEventsAtLeast11: true,
  wordsCloud: plan.variablesAfterRender.local.wordsCloud,
}, null, 2));
NODE
```

Expected:

```json
{
  "profileId": 100001,
  "activeNodes": 32,
  "messages": 32,
  "macroEventsAtLeast11": true,
  "wordsCloud": "不少于1000"
}
```

If empty rendered nodes are filtered, `messages` may be lower than 32 while `activeNodes` remains 32.

- [ ] **Step 4: Update spec implementation status**

Append this section to `docs/superpowers/specs/2026-05-18-preset2agent-design.md`:

```md
## Implementation Results

### MVP Static Replay

Implemented files:

- `src/types.ts`
- `src/parser.ts`
- `src/profile.ts`
- `src/macro.ts`
- `src/render.ts`
- `src/budget.ts`
- `src/cli.ts`

Verification commands:

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/xiajin-plan.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```

Results:

- Parser reads all three sample JSON files.
- 夏瑾 profile 100001 resolves 32 active prompts.
- Hana profile 100001 resolves 77 active prompts.
- 双人成行 profile 100001 resolves 76 active prompts and 1 active in-chat prompt.
- Macro renderer records setvar/getvar/random/trim/comment/template events.
- CLI exports `.preset2agent/xiajin-plan.json`.
```

- [ ] **Step 5: Run incomplete-marker scan**

Run:

```bash
python3 - <<'PY'
from pathlib import Path
markers = ['TO' + 'DO', 'TB' + 'D', 'place' + 'holder']
paths = [Path('docs'), Path('src'), Path('tests')]
for root in paths:
    if not root.exists():
        continue
    for path in root.rglob('*'):
        if path.is_file():
            text = path.read_text(errors='ignore')
            for marker in markers:
                if marker in text:
                    print(f'{path}: contains {marker}')
PY
```

Expected:

```txt
```

Empty output means the scan passed.

- [ ] **Step 6: Review diff**

Run:

```bash
jj diff
```

Expected: diff shows TypeScript scaffold, source modules, tests, docs, and generated `.preset2agent/xiajin-plan.json` if it remains tracked.

- [ ] **Step 7: Commit final MVP**

```bash
jj status
jj commit -m "feat: implement preset static replay MVP"
```

---

## Self-Review Checklist

Spec coverage:

- `PromptRegistry` and duplicate identifier preservation: Task 2.
- `PromptOrderProfile` and active prompt counts: Task 3.
- Macro renderer and trace: Task 4.
- PromptPlan renderer: Task 5.
- Budget report: Task 6.
- CLI export: Task 7.
- Verification and spec results: Task 8.

Type consistency:

- `PromptRegistry.byIdentifier` is used by `resolveActiveNodes`.
- `RuntimeState` is created by `createDefaultRuntimeState` and consumed by `renderMacros` and `renderPromptPlan`.
- `PromptPlan.trace.budget` and `PromptPlan.budget` share the same `BudgetReport` value.
- `PromptMessage.slot` uses `relative | in-chat`, matching `PromptInjection.mode`.

Verification commands for the full plan:

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/xiajin-plan.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```
