# Preset2Agent Pi Extension Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a project-local Pi extension that exposes `preset2agent` story generation as LLM-callable tools using the audited Phase 5 runtime.

**Architecture:** The extension lives in `.pi/extensions/preset2agent/` and imports existing project runtime modules from `src/`. Most logic is factored into testable pure helpers: config resolution, state reconstruction, provider adaptation, input building, and tool execution. The Pi entry point only registers tools and commands.

**Tech Stack:** TypeScript ESM, Pi extension API, TypeBox, `@earendil-works/pi-ai` `complete()`, existing `preset2agent` runtime APIs, Vitest, Jujutsu.

---

## File map

- Create: `.pi/extensions/preset2agent/config.json` — default preset/card/profile/provider/output configuration.
- Create: `.pi/extensions/preset2agent/types.ts` — extension argument, config, details, and state types.
- Create: `.pi/extensions/preset2agent/config.ts` — config loader, path resolver, override merger, and validation helpers.
- Create: `.pi/extensions/preset2agent/state.ts` — story state creation, branch reconstruction, update, reset, and summary helpers.
- Create: `.pi/extensions/preset2agent/providers.ts` — Pi model provider adapter and OpenAI-compatible provider resolver.
- Create: `.pi/extensions/preset2agent/card.ts` — character-card dynamic slot, history, and World Info builders.
- Create: `.pi/extensions/preset2agent/generate.ts` — pure `executeGenerateStory()` orchestration used by the registered tool.
- Create: `.pi/extensions/preset2agent/index.ts` — Pi extension entry point registering tools and command.
- Modify: `tsconfig.json` — include `.pi/extensions/**/*.ts` in typecheck/build.
- Create: `tests/pi-extension/config.test.ts`.
- Create: `tests/pi-extension/state.test.ts`.
- Create: `tests/pi-extension/providers.test.ts`.
- Create: `tests/pi-extension/card.test.ts`.
- Create: `tests/pi-extension/generate.test.ts`.
- Create: `tests/pi-extension/index.test.ts`.
- Modify: `docs/superpowers/specs/2026-05-19-preset2agent-pi-extension-design.md` — append implementation results after execution.

---

## Task 1: Config, types, and TypeScript inclusion

**Files:**
- Create: `.pi/extensions/preset2agent/config.json`
- Create: `.pi/extensions/preset2agent/types.ts`
- Create: `.pi/extensions/preset2agent/config.ts`
- Modify: `tsconfig.json`
- Test: `tests/pi-extension/config.test.ts`

- [ ] **Step 1: Write failing config tests**

Create `tests/pi-extension/config.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXTENSION_CONFIG,
  assertFiniteInteger,
  assertNonEmptyText,
  mergeGenerateStoryParams,
  resolveProjectPath,
} from '../../.pi/extensions/preset2agent/config.js';
import type { GenerateStoryParams } from '../../.pi/extensions/preset2agent/types.js';

describe('preset2agent extension config', () => {
  it('ships Seraphina audit defaults', () => {
    expect(DEFAULT_EXTENSION_CONFIG).toMatchObject({
      presetPath: '夏瑾 双鱼座 Beta 0.40.json',
      cardPath: 'default_Seraphina.png',
      profile: 100001,
      userName: 'User',
      charName: 'Seraphina',
      defaultProvider: { mode: 'currentPiModel' },
      output: { returnMode: 'story', includeTraceSummary: true, persistState: true },
    });
  });

  it('merges tool params over config defaults', () => {
    const params: GenerateStoryParams = {
      nextUserMessage: 'Continue from the glade.',
      userName: 'Reader',
      provider: { mode: 'openaiCompatible', endpoint: 'http://127.0.0.1:8020/v1/chat/completions', model: 'audit-model' },
      persistState: false,
    };

    const resolved = mergeGenerateStoryParams(DEFAULT_EXTENSION_CONFIG, params);

    expect(resolved.nextUserMessage).toBe('Continue from the glade.');
    expect(resolved.userName).toBe('Reader');
    expect(resolved.charName).toBe('Seraphina');
    expect(resolved.provider).toEqual(params.provider);
    expect(resolved.persistState).toBe(false);
    expect(resolved.returnMode).toBe('story');
  });

  it('resolves relative project paths from cwd', () => {
    expect(resolveProjectPath('/repo/project', 'default_Seraphina.png')).toBe('/repo/project/default_Seraphina.png');
    expect(resolveProjectPath('/repo/project', '/tmp/card.png')).toBe('/tmp/card.png');
  });

  it('validates finite integer profile values, non-empty messages, and provider fields', () => {
    expect(() => assertFiniteInteger('profile', 100001)).not.toThrow();
    expect(() => assertFiniteInteger('profile', 1.5)).toThrow('Invalid profile: expected a finite integer');
    expect(() => assertNonEmptyText('nextUserMessage', '  hi  ')).not.toThrow();
    expect(() => assertNonEmptyText('nextUserMessage', '   ')).toThrow('Invalid nextUserMessage: expected non-empty text');
    expect(() => mergeGenerateStoryParams(DEFAULT_EXTENSION_CONFIG, {
      nextUserMessage: 'hi',
      provider: { mode: 'openaiCompatible', endpoint: 'ftp://bad', model: 'audit-model' },
    })).toThrow('Invalid openaiCompatible.endpoint: expected absolute HTTP(S) URL');
  });
});
```

- [ ] **Step 2: Run the failing test**

Run:

```bash
npx vitest run tests/pi-extension/config.test.ts --reporter=dot
```

Expected: FAIL with missing module `.pi/extensions/preset2agent/config.js`.

- [ ] **Step 3: Add `config.json`**

Create `.pi/extensions/preset2agent/config.json`:

```json
{
  "presetPath": "夏瑾 双鱼座 Beta 0.40.json",
  "cardPath": "default_Seraphina.png",
  "profile": 100001,
  "userName": "User",
  "charName": "Seraphina",
  "defaultProvider": { "mode": "currentPiModel" },
  "output": {
    "returnMode": "story",
    "includeTraceSummary": true,
    "persistState": true
  }
}
```

- [ ] **Step 4: Add extension types**

Create `.pi/extensions/preset2agent/types.ts`:

```ts
import type { RuntimeTurnResult, VariableStore } from '../../../src/types.js';

export type ReturnMode = 'story' | 'details' | 'plan';

export type ProviderOverride =
  | { mode: 'currentPiModel' }
  | { mode: 'piModel'; provider: string; model: string }
  | {
      mode: 'openaiCompatible';
      endpoint: string;
      model: string;
      apiKeyEnv?: string;
      apiKey?: string;
    };

export type Preset2AgentExtensionConfig = {
  presetPath: string;
  cardPath?: string;
  profile?: number;
  userName: string;
  charName: string;
  defaultProvider?: ProviderOverride;
  output: {
    returnMode: ReturnMode;
    includeTraceSummary: boolean;
    persistState: boolean;
  };
};

export type SimpleHistoryMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export type GenerateStoryParams = {
  nextUserMessage: string;
  presetPath?: string;
  cardPath?: string;
  profile?: number;
  userName?: string;
  charName?: string;
  provider?: ProviderOverride;
  returnMode?: ReturnMode;
  persistState?: boolean;
  resetState?: boolean;
  historyMessages?: SimpleHistoryMessage[];
  variables?: Partial<VariableStore>;
  worldInfoScanText?: string[];
};

export type ResolvedGenerateStoryParams = {
  nextUserMessage: string;
  presetPath: string;
  cardPath?: string;
  profile?: number;
  userName: string;
  charName: string;
  provider: ProviderOverride;
  returnMode: ReturnMode;
  includeTraceSummary: boolean;
  persistState: boolean;
  resetState: boolean;
  historyMessages?: SimpleHistoryMessage[];
  variables?: Partial<VariableStore>;
  worldInfoScanText: string[];
};

export type PlanSummary = {
  messageCount: number;
  activeNodeCount: number;
  worldInfoActivatedCount: number;
  regexScriptCount: number;
};

export type OutputSummary = {
  textLength: number;
  statusBlockCount: number;
  actionOptionCount: number;
  variablePatchCount: number;
};

export type StoryRuntimeState = {
  version: 1;
  stateId: string;
  presetPath: string;
  cardPath?: string;
  profile?: number;
  userName: string;
  charName: string;
  historyMessages: SimpleHistoryMessage[];
  variables: VariableStore;
  lastTraceSummary?: PlanSummary & OutputSummary;
  updatedAt: string;
};

export type GenerateStoryDetails = {
  story?: string;
  returnMode: ReturnMode;
  stateId: string;
  presetPath: string;
  cardPath?: string;
  profile?: number;
  provider: {
    mode: ProviderOverride['mode'];
    model: string;
  };
  planSummary: PlanSummary;
  outputSummary: OutputSummary;
  runtimeResult?: RuntimeTurnResult;
};

export type GetStoryStateParams = {
  includeHistory?: boolean;
  includeVariables?: boolean;
  includeLastTrace?: boolean;
};

export type ResetStoryStateParams = {
  confirm: 'reset';
};
```

- [ ] **Step 5: Add config helpers**

Create `.pi/extensions/preset2agent/config.ts`:

```ts
import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import type {
  GenerateStoryParams,
  Preset2AgentExtensionConfig,
  ProviderOverride,
  ResolvedGenerateStoryParams,
} from './types.js';

export const DEFAULT_EXTENSION_CONFIG = JSON.parse(
  readFileSync(new URL('./config.json', import.meta.url), 'utf8'),
) as Preset2AgentExtensionConfig;

export function resolveProjectPath(cwd: string, path: string): string {
  return isAbsolute(path) ? path : resolve(cwd, path);
}

export function assertFiniteInteger(name: string, value: number | undefined): void {
  if (value === undefined) return;
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new Error(`Invalid ${name}: expected a finite integer`);
  }
}

export function assertNonEmptyText(name: string, value: string): void {
  if (value.trim().length === 0) {
    throw new Error(`Invalid ${name}: expected non-empty text`);
  }
}

export function assertProviderOverride(provider: ProviderOverride): void {
  if (provider.mode === 'piModel') {
    assertNonEmptyText('piModel.provider', provider.provider);
    assertNonEmptyText('piModel.model', provider.model);
  }

  if (provider.mode === 'openaiCompatible') {
    assertNonEmptyText('openaiCompatible.model', provider.model);
    try {
      const url = new URL(provider.endpoint);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error('bad protocol');
      }
    } catch {
      throw new Error('Invalid openaiCompatible.endpoint: expected absolute HTTP(S) URL');
    }
  }
}

export function readExtensionConfig(path?: string): Preset2AgentExtensionConfig {
  if (!path) return DEFAULT_EXTENSION_CONFIG;
  return JSON.parse(readFileSync(path, 'utf8')) as Preset2AgentExtensionConfig;
}

export function mergeGenerateStoryParams(
  config: Preset2AgentExtensionConfig,
  params: GenerateStoryParams,
): ResolvedGenerateStoryParams {
  assertNonEmptyText('nextUserMessage', params.nextUserMessage);
  const profile = params.profile ?? config.profile;
  assertFiniteInteger('profile', profile);
  const provider = params.provider ?? config.defaultProvider ?? { mode: 'currentPiModel' };
  assertProviderOverride(provider);

  return {
    nextUserMessage: params.nextUserMessage,
    presetPath: params.presetPath ?? config.presetPath,
    cardPath: params.cardPath ?? config.cardPath,
    profile,
    userName: params.userName ?? config.userName,
    charName: params.charName ?? config.charName,
    provider,
    returnMode: params.returnMode ?? config.output.returnMode,
    includeTraceSummary: config.output.includeTraceSummary,
    persistState: params.persistState ?? config.output.persistState,
    resetState: params.resetState ?? false,
    historyMessages: params.historyMessages,
    variables: params.variables,
    worldInfoScanText: params.worldInfoScanText ?? [],
  };
}
```

- [ ] **Step 6: Include extension TypeScript in project typecheck**

Modify `tsconfig.json` include:

```json
"include": ["src/**/*.ts", "tests/**/*.ts", ".pi/extensions/**/*.ts", "vitest.config.ts"]
```

- [ ] **Step 7: Run config test and typecheck**

Run:

```bash
npx vitest run tests/pi-extension/config.test.ts --reporter=dot
npm run typecheck
```

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
jj describe -m "feat: add preset2agent extension config"
jj new
```

---

## Task 2: Story state helpers

**Files:**
- Create: `.pi/extensions/preset2agent/state.ts`
- Test: `tests/pi-extension/state.test.ts`

- [ ] **Step 1: Write failing state tests**

Create `tests/pi-extension/state.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  createInitialStoryState,
  createStateSummary,
  resetStoryState,
  updateStoryStateAfterTurn,
} from '../../.pi/extensions/preset2agent/state.js';
import type { ResolvedGenerateStoryParams, StoryRuntimeState } from '../../.pi/extensions/preset2agent/types.js';
import type { RuntimeTurnResult } from '../../src/types.js';

function params(): ResolvedGenerateStoryParams {
  return {
    nextUserMessage: 'We entered Eldoria.',
    presetPath: '夏瑾 双鱼座 Beta 0.40.json',
    cardPath: 'default_Seraphina.png',
    profile: 100001,
    userName: 'User',
    charName: 'Seraphina',
    provider: { mode: 'currentPiModel' },
    returnMode: 'story',
    includeTraceSummary: true,
    persistState: true,
    resetState: false,
    worldInfoScanText: [],
  };
}

function runtimeResult(text: string): RuntimeTurnResult {
  return {
    plan: {
      messages: [],
      activeNodes: [],
      trace: {
        regexScripts: [],
        worldInfo: { activatedEntryIds: ['wi-1'] },
      },
    },
    output: { text, statusBlocks: [], actionOptions: [], variablePatches: [] },
    stateAfter: { variables: { local: { output: 'yes' }, global: {}, outlets: {} } },
  } as unknown as RuntimeTurnResult;
}

describe('preset2agent extension story state', () => {
  it('creates initial state from resolved params', () => {
    const state = createInitialStoryState(params(), 'state-1', '2026-05-19T00:00:00.000Z');

    expect(state).toMatchObject({
      version: 1,
      stateId: 'state-1',
      presetPath: '夏瑾 双鱼座 Beta 0.40.json',
      cardPath: 'default_Seraphina.png',
      profile: 100001,
      userName: 'User',
      charName: 'Seraphina',
      historyMessages: [],
      variables: { local: {}, global: {}, outlets: {} },
    });
  });

  it('updates history, variables, and trace summary after a turn', () => {
    const initial = createInitialStoryState(params(), 'state-1', '2026-05-19T00:00:00.000Z');
    const next = updateStoryStateAfterTurn(initial, params(), runtimeResult('Story output'), '2026-05-19T01:00:00.000Z');

    expect(next.historyMessages).toEqual([
      { role: 'user', content: 'We entered Eldoria.' },
      { role: 'assistant', content: 'Story output' },
    ]);
    expect(next.variables.local.output).toBe('yes');
    expect(next.lastTraceSummary).toMatchObject({
      messageCount: 0,
      activeNodeCount: 0,
      worldInfoActivatedCount: 1,
      textLength: 12,
    });
  });

  it('summarizes and resets state', () => {
    const state: StoryRuntimeState = updateStoryStateAfterTurn(
      createInitialStoryState(params(), 'state-1', '2026-05-19T00:00:00.000Z'),
      params(),
      runtimeResult('Story output'),
      '2026-05-19T01:00:00.000Z',
    );

    expect(createStateSummary(state, { includeHistory: false, includeVariables: false, includeLastTrace: true })).toMatchObject({
      stateId: 'state-1',
      historyLength: 2,
      lastUserMessage: 'We entered Eldoria.',
      lastAssistantLength: 12,
      lastTraceSummary: state.lastTraceSummary,
    });

    const reset = resetStoryState(state, 'state-2', '2026-05-19T02:00:00.000Z');
    expect(reset.historyMessages).toEqual([]);
    expect(reset.variables).toEqual({ local: {}, global: {}, outlets: {} });
    expect(reset.stateId).toBe('state-2');
  });
});
```

- [ ] **Step 2: Run failing state tests**

Run:

```bash
npx vitest run tests/pi-extension/state.test.ts --reporter=dot
```

Expected: FAIL with missing module `.pi/extensions/preset2agent/state.js`.

- [ ] **Step 3: Implement state helpers**

Create `.pi/extensions/preset2agent/state.ts`:

```ts
import type { RuntimeTurnResult, VariableStore } from '../../../src/types.js';
import type {
  GetStoryStateParams,
  OutputSummary,
  PlanSummary,
  ResolvedGenerateStoryParams,
  StoryRuntimeState,
} from './types.js';

export const STORY_STATE_CUSTOM_TYPE = 'preset2agent-story-state';

function emptyVariables(): VariableStore {
  return { local: {}, global: {}, outlets: {} };
}

export function createInitialStoryState(
  params: ResolvedGenerateStoryParams,
  stateId = crypto.randomUUID(),
  now = new Date().toISOString(),
): StoryRuntimeState {
  return {
    version: 1,
    stateId,
    presetPath: params.presetPath,
    cardPath: params.cardPath,
    profile: params.profile,
    userName: params.userName,
    charName: params.charName,
    historyMessages: [],
    variables: {
      local: { ...(params.variables?.local ?? {}) },
      global: { ...(params.variables?.global ?? {}) },
      outlets: { ...(params.variables?.outlets ?? {}) },
    },
    updatedAt: now,
  };
}

export function createPlanSummary(result: RuntimeTurnResult): PlanSummary {
  return {
    messageCount: result.plan.messages.length,
    activeNodeCount: result.plan.activeNodes.length,
    worldInfoActivatedCount: result.plan.trace.worldInfo.activatedEntryIds.length,
    regexScriptCount: result.plan.trace.regexScripts.length,
  };
}

export function createOutputSummary(result: RuntimeTurnResult): OutputSummary {
  return {
    textLength: result.output.text.length,
    statusBlockCount: result.output.statusBlocks.length,
    actionOptionCount: result.output.actionOptions.length,
    variablePatchCount: result.output.variablePatches.length,
  };
}

export function updateStoryStateAfterTurn(
  state: StoryRuntimeState,
  params: ResolvedGenerateStoryParams,
  result: RuntimeTurnResult,
  now = new Date().toISOString(),
): StoryRuntimeState {
  return {
    ...state,
    presetPath: params.presetPath,
    cardPath: params.cardPath,
    profile: params.profile,
    userName: params.userName,
    charName: params.charName,
    historyMessages: [
      ...state.historyMessages,
      { role: 'user', content: params.nextUserMessage.replace(/\r\n/g, '\n').replace(/\r/g, '\n') },
      { role: 'assistant', content: result.output.text },
    ],
    variables: structuredClone(result.stateAfter.variables),
    lastTraceSummary: { ...createPlanSummary(result), ...createOutputSummary(result) },
    updatedAt: now,
  };
}

export function resetStoryState(
  state: StoryRuntimeState,
  stateId = crypto.randomUUID(),
  now = new Date().toISOString(),
): StoryRuntimeState {
  return {
    ...state,
    stateId,
    historyMessages: [],
    variables: emptyVariables(),
    lastTraceSummary: undefined,
    updatedAt: now,
  };
}

export function createStateSummary(
  state: StoryRuntimeState,
  options: GetStoryStateParams,
): Record<string, unknown> {
  const lastUser = [...state.historyMessages].reverse().find((message) => message.role === 'user');
  const lastAssistant = [...state.historyMessages].reverse().find((message) => message.role === 'assistant');
  return {
    stateId: state.stateId,
    presetPath: state.presetPath,
    cardPath: state.cardPath,
    profile: state.profile,
    userName: state.userName,
    charName: state.charName,
    historyLength: state.historyMessages.length,
    lastUserMessage: lastUser?.content,
    lastAssistantLength: lastAssistant?.content.length ?? 0,
    updatedAt: state.updatedAt,
    historyMessages: options.includeHistory ? state.historyMessages : undefined,
    variables: options.includeVariables ? state.variables : undefined,
    lastTraceSummary: options.includeLastTrace ? state.lastTraceSummary : undefined,
  };
}
```

- [ ] **Step 4: Run state tests**

Run:

```bash
npx vitest run tests/pi-extension/state.test.ts --reporter=dot
npm run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
jj describe -m "feat: add preset2agent extension state"
jj new
```

---

## Task 3: Provider adapters for Pi models and endpoint mode

**Files:**
- Create: `.pi/extensions/preset2agent/providers.ts`
- Test: `tests/pi-extension/providers.test.ts`

- [ ] **Step 1: Write failing provider tests**

Create `tests/pi-extension/providers.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  createOpenAIProviderFromOverride,
  getProviderModelLabel,
  resolveApiKey,
} from '../../.pi/extensions/preset2agent/providers.js';

describe('preset2agent extension providers', () => {
  it('resolves api key from explicit value or env var', () => {
    process.env.PRESET2AGENT_TEST_KEY = 'from-env';
    expect(resolveApiKey({ apiKey: 'direct' })).toBe('direct');
    expect(resolveApiKey({ apiKeyEnv: 'PRESET2AGENT_TEST_KEY' })).toBe('from-env');
    expect(resolveApiKey({})).toBeUndefined();
    delete process.env.PRESET2AGENT_TEST_KEY;
  });

  it('creates OpenAI-compatible provider from override without exposing api key in label', async () => {
    const calls: unknown[] = [];
    const provider = createOpenAIProviderFromOverride(
      { mode: 'openaiCompatible', endpoint: 'http://127.0.0.1:8020/v1/chat/completions', model: 'audit-model', apiKey: 'secret' },
      async (url, init) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ id: 'resp', model: 'audit-model', choices: [{ message: { content: 'story' } }] }), { status: 200 });
      },
    );

    const response = await provider.complete({
      model: 'audit-model',
      messages: [{ role: 'user', content: 'hello' }],
      stream: false,
      metadata: { presetName: 'preset', profileId: 100001, generationType: 'normal' },
    });

    expect(response.text).toBe('story');
    expect(calls).toHaveLength(1);
    expect(getProviderModelLabel({ mode: 'openaiCompatible', endpoint: 'http://x', model: 'audit-model', apiKey: 'secret' })).toBe('audit-model');
  });
});
```

- [ ] **Step 2: Run failing provider tests**

Run:

```bash
npx vitest run tests/pi-extension/providers.test.ts --reporter=dot
```

Expected: FAIL with missing module `.pi/extensions/preset2agent/providers.js`.

- [ ] **Step 3: Implement endpoint helper and Pi provider adapter**

Create `.pi/extensions/preset2agent/providers.ts`:

```ts
import { complete } from '@earendil-works/pi-ai';
import { createOpenAICompatibleProvider } from '../../../src/provider.js';
import type { ChatCompletionProvider, ProviderRequest, ProviderResponse } from '../../../src/types.js';
import type { ProviderOverride } from './types.js';

export type PiModelLike = {
  provider: string;
  id: string;
};

export type ModelRegistryLike = {
  find(provider: string, model: string): PiModelLike | undefined;
  getApiKeyAndHeaders(model: PiModelLike): Promise<
    | { ok: true; apiKey?: string; headers?: Record<string, string> }
    | { ok: false; error: string }
  >;
};

export function resolveApiKey(input: { apiKey?: string; apiKeyEnv?: string }): string | undefined {
  if (input.apiKey) return input.apiKey;
  if (input.apiKeyEnv) return process.env[input.apiKeyEnv];
  return undefined;
}

export function getProviderModelLabel(provider: ProviderOverride): string {
  if (provider.mode === 'currentPiModel') return 'current-pi-model';
  if (provider.mode === 'piModel') return `${provider.provider}/${provider.model}`;
  return provider.model;
}

export function createOpenAIProviderFromOverride(
  provider: Extract<ProviderOverride, { mode: 'openaiCompatible' }>,
  fetchImpl?: typeof fetch,
): ChatCompletionProvider {
  return createOpenAICompatibleProvider({
    endpoint: provider.endpoint,
    apiKey: resolveApiKey(provider),
    fetchImpl,
  });
}

function toPiMessages(request: ProviderRequest) {
  return request.messages.map((message) => ({
    role: message.role,
    content: [{ type: 'text' as const, text: message.content }],
    timestamp: Date.now(),
  }));
}

export function createPiModelProvider(input: {
  model: PiModelLike;
  modelRegistry: ModelRegistryLike;
  signal?: AbortSignal;
}): ChatCompletionProvider {
  return {
    name: 'pi-model',
    async complete(request: ProviderRequest): Promise<ProviderResponse> {
      const auth = await input.modelRegistry.getApiKeyAndHeaders(input.model);
      if (!auth.ok || !auth.apiKey) {
        throw new Error(auth.ok ? `No API key for ${input.model.provider}/${input.model.id}` : auth.error);
      }

      const response = await complete(
        input.model,
        { messages: toPiMessages(request) },
        { apiKey: auth.apiKey, headers: auth.headers, signal: input.signal },
      );

      if (response.stopReason === 'aborted') {
        throw new Error('Preset2Agent generation aborted');
      }

      const text = response.content
        .filter((content): content is { type: 'text'; text: string } => content.type === 'text')
        .map((content) => content.text)
        .join('\n');

      return {
        id: `pi-${Date.now()}`,
        model: `${input.model.provider}/${input.model.id}`,
        text,
        raw: { stopReason: response.stopReason, content: response.content },
      };
    },
  };
}

export function resolvePiModelProvider(input: {
  provider: Extract<ProviderOverride, { mode: 'currentPiModel' | 'piModel' }>;
  currentModel?: PiModelLike;
  modelRegistry: ModelRegistryLike;
  signal?: AbortSignal;
}): ChatCompletionProvider {
  const model = input.provider.mode === 'currentPiModel'
    ? input.currentModel
    : input.modelRegistry.find(input.provider.provider, input.provider.model);

  if (!model) {
    throw new Error(
      input.provider.mode === 'currentPiModel'
        ? 'No Pi model selected for preset2agent generation'
        : `Pi model not found: ${input.provider.provider}/${input.provider.model}`,
    );
  }

  return createPiModelProvider({ model, modelRegistry: input.modelRegistry, signal: input.signal });
}
```

- [ ] **Step 4: Run provider tests and typecheck**

Run:

```bash
npx vitest run tests/pi-extension/providers.test.ts --reporter=dot
npm run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
jj describe -m "feat: add preset2agent extension providers"
jj new
```

---

## Task 4: Character card and runtime input builder

**Files:**
- Create: `.pi/extensions/preset2agent/card.ts`
- Test: `tests/pi-extension/card.test.ts`

- [ ] **Step 1: Write failing card/input tests**

Create `tests/pi-extension/card.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { buildCardRuntimeInput, toPromptHistoryMessages } from '../../.pi/extensions/preset2agent/card.js';

describe('preset2agent extension card helpers', () => {
  it('builds dynamic slots, first message history, and world info entries from Seraphina card', () => {
    const result = buildCardRuntimeInput({
      cardPath: 'default_Seraphina.png',
      userName: 'User',
      charName: 'Seraphina',
      nextUserMessage: 'We entered Eldoria and found the glade.',
      existingHistory: [],
      cwd: process.cwd(),
    });

    expect(result.dynamicSlots.charDescription).toContain("[Seraphina's Personality=");
    expect(result.historyMessages[0]!.role).toBe('assistant');
    expect(result.historyMessages[0]!.content).toContain('You wake with a start');
    expect(result.historyMessages.at(-1)).toMatchObject({ role: 'user', content: 'We entered Eldoria and found the glade.' });
    expect(result.worldInfo.entries.map((entry) => entry.title)).toEqual(['eldoria', 'shadowfang', 'glade', 'power']);
  });

  it('converts simple history to PromptMessage history with LF line endings', () => {
    expect(toPromptHistoryMessages([{ role: 'user', content: 'a\r\nb' }])).toEqual([
      { role: 'user', content: 'a\nb', sourceNodeIds: ['extension:history:0'], slot: 'relative' },
    ]);
  });
});
```

- [ ] **Step 2: Run failing card tests**

Run:

```bash
npx vitest run tests/pi-extension/card.test.ts --reporter=dot
```

Expected: FAIL with missing module `.pi/extensions/preset2agent/card.js`.

- [ ] **Step 3: Implement card helpers**

Create `.pi/extensions/preset2agent/card.ts`:

```ts
import { resolve } from 'node:path';
import {
  characterBookToWorldInfoEntries,
  readCharacterCardPng,
} from '../../../src/character-card.js';
import type { DynamicPromptSlots, PromptMessage, WorldInfoInput } from '../../../src/types.js';
import type { SimpleHistoryMessage } from './types.js';

function lf(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

export function toPromptHistoryMessages(history: SimpleHistoryMessage[]): PromptMessage[] {
  return history.map((message, index) => ({
    role: message.role,
    content: lf(message.content),
    sourceNodeIds: [`extension:history:${index}`],
    slot: 'relative',
  }));
}

export function buildCardRuntimeInput(input: {
  cardPath?: string;
  userName: string;
  charName: string;
  nextUserMessage: string;
  existingHistory: SimpleHistoryMessage[];
  cwd: string;
  worldInfoScanText?: string[];
}): {
  dynamicSlots: DynamicPromptSlots;
  historyMessages: PromptMessage[];
  worldInfo?: WorldInfoInput;
} {
  const history: SimpleHistoryMessage[] = [...input.existingHistory];
  const dynamicSlots: DynamicPromptSlots = {};
  let worldInfo: WorldInfoInput | undefined;

  if (input.cardPath) {
    const resolvedCardPath = resolve(input.cwd, input.cardPath);
    const card = readCharacterCardPng(resolvedCardPath);
    const data = card.data ?? {};
    const firstMes = String(data.first_mes ?? card.first_mes ?? '');

    dynamicSlots.charDescription = String(data.description ?? card.description ?? '');
    dynamicSlots.charPersonality = String(data.personality ?? card.personality ?? '');
    dynamicSlots.scenario = String(data.scenario ?? card.scenario ?? '');
    dynamicSlots.dialogueExamples = String(data.mes_example ?? card.mes_example ?? '');

    if (history.length === 0 && firstMes.length > 0) {
      history.push({ role: 'assistant', content: firstMes });
    }

    const entries = characterBookToWorldInfoEntries({ card, sourcePath: resolvedCardPath });
    worldInfo = {
      entries,
      settings: { scanDepth: 2, includeNames: true, tokenBudget: 12000, recursiveScan: false },
      extraScanText: input.worldInfoScanText,
    };
  }

  history.push({ role: 'user', content: input.nextUserMessage });

  return {
    dynamicSlots,
    historyMessages: toPromptHistoryMessages(history),
    worldInfo,
  };
}
```

- [ ] **Step 4: Run card tests and typecheck**

Run:

```bash
npx vitest run tests/pi-extension/card.test.ts --reporter=dot
npm run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
jj describe -m "feat: build preset2agent extension card inputs"
jj new
```

---

## Task 5: Generate-story executor

**Files:**
- Create: `.pi/extensions/preset2agent/generate.ts`
- Test: `tests/pi-extension/generate.test.ts`

- [ ] **Step 1: Write failing generate tests**

Create `tests/pi-extension/generate.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { DEFAULT_EXTENSION_CONFIG } from '../../.pi/extensions/preset2agent/config.js';
import { executeGenerateStory } from '../../.pi/extensions/preset2agent/generate.js';
import type { ChatCompletionProvider } from '../../src/types.js';

function provider(text = 'Generated story {{setvar::mood::calm}}'): ChatCompletionProvider {
  return {
    name: 'test-provider',
    async complete(request) {
      return { id: 'response', model: request.model, text, raw: { request } };
    },
  };
}

describe('executeGenerateStory', () => {
  it('runs the runtime with config defaults and returns terminating story result', async () => {
    const result = await executeGenerateStory({
      cwd: process.cwd(),
      config: DEFAULT_EXTENSION_CONFIG,
      params: { nextUserMessage: 'We entered Eldoria and found the glade.' },
      state: undefined,
      providerFactory: async () => ({ provider: provider(), modelLabel: 'audit-model' }),
      now: () => '2026-05-19T00:00:00.000Z',
      stateIdFactory: () => 'state-1',
    });

    expect(result.toolResult.terminate).toBe(true);
    expect(result.toolResult.content[0]!.type).toBe('text');
    expect(result.details.story).toContain('Generated story');
    expect(result.nextState.historyMessages).toHaveLength(3);
    expect(result.nextState.variables.local.mood).toBe('calm');
    expect(result.details.planSummary.messageCount).toBe(25);
  });

  it('returns plan details and skips provider in plan mode', async () => {
    let called = false;
    const result = await executeGenerateStory({
      cwd: process.cwd(),
      config: DEFAULT_EXTENSION_CONFIG,
      params: { nextUserMessage: 'Inspect plan.', returnMode: 'plan', persistState: false },
      state: undefined,
      providerFactory: async () => {
        called = true;
        return { provider: provider(), modelLabel: 'audit-model' };
      },
      now: () => '2026-05-19T00:00:00.000Z',
      stateIdFactory: () => 'state-1',
    });

    expect(called).toBe(false);
    expect(result.toolResult.terminate).toBe(false);
    expect(result.details.runtimeResult).toBeDefined();
    expect(result.nextState).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run failing generate tests**

Run:

```bash
npx vitest run tests/pi-extension/generate.test.ts --reporter=dot
```

Expected: FAIL with missing module `.pi/extensions/preset2agent/generate.js`.

- [ ] **Step 3: Implement generate executor**

Create `.pi/extensions/preset2agent/generate.ts`:

```ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createDefaultRuntimeState } from '../../../src/macro.js';
import { parsePreset } from '../../../src/parser.js';
import { selectPromptOrderProfile } from '../../../src/profile.js';
import { renderPromptPlan } from '../../../src/render.js';
import { runPresetAgentTurn } from '../../../src/runtime.js';
import type { ChatCompletionProvider, RuntimeTurnResult } from '../../../src/types.js';
import { mergeGenerateStoryParams } from './config.js';
import { buildCardRuntimeInput } from './card.js';
import {
  createInitialStoryState,
  createOutputSummary,
  createPlanSummary,
  updateStoryStateAfterTurn,
} from './state.js';
import type {
  GenerateStoryDetails,
  GenerateStoryParams,
  Preset2AgentExtensionConfig,
  StoryRuntimeState,
} from './types.js';

export type GenerateProviderFactory = (input: {
  providerMode: ReturnType<typeof mergeGenerateStoryParams>['provider'];
}) => Promise<{ provider: ChatCompletionProvider; modelLabel: string }>;

export type ExecuteGenerateStoryInput = {
  cwd: string;
  config: Preset2AgentExtensionConfig;
  params: GenerateStoryParams;
  state: StoryRuntimeState | undefined;
  providerFactory: GenerateProviderFactory;
  now?: () => string;
  stateIdFactory?: () => string;
};

function visibleText(story: string | undefined, details: GenerateStoryDetails): string {
  if (details.returnMode === 'plan') {
    return `PromptPlan ready: ${details.planSummary.messageCount} messages, ${details.planSummary.activeNodeCount} active prompts.`;
  }
  const trace = `Trace: ${details.planSummary.messageCount} messages · ${details.planSummary.activeNodeCount} active prompts · ${details.planSummary.worldInfoActivatedCount} world info entries · ${details.outputSummary.variablePatchCount} variable patches`;
  return story ? `${story}\n\n---\n${trace}` : trace;
}

function createDryRunResult(plan: ReturnType<typeof renderPromptPlan>): RuntimeTurnResult {
  const text = '';
  return {
    plan,
    providerRequest: { model: 'plan-only', messages: plan.messages.map(({ role, content }) => ({ role, content })), stream: false, metadata: plan.meta },
    providerResponse: { id: 'plan-only', model: 'plan-only', text, raw: { planOnly: true } },
    output: { text, statusBlocks: [], actionOptions: [], variablePatches: [] },
    stateAfter: createDefaultRuntimeState({ variables: plan.variablesAfterRender }),
    trace: {
      provider: { name: 'plan-only', model: 'plan-only', messageCount: plan.messages.length, responseId: 'plan-only' },
      output: { textLength: 0, statusBlockCount: 0, actionOptionCount: 0, variablePatchCount: 0 },
      generationTrace: plan.trace,
      reviews: [],
    },
  };
}

export async function executeGenerateStory(input: ExecuteGenerateStoryInput): Promise<{
  toolResult: { content: Array<{ type: 'text'; text: string }>; details: GenerateStoryDetails; terminate: boolean };
  details: GenerateStoryDetails;
  nextState?: StoryRuntimeState;
}> {
  const now = input.now ?? (() => new Date().toISOString());
  const stateIdFactory = input.stateIdFactory ?? (() => crypto.randomUUID());
  const params = mergeGenerateStoryParams(input.config, input.params);
  const rawPreset = JSON.parse(readFileSync(resolve(input.cwd, params.presetPath), 'utf8'));
  const bundle = parsePreset(rawPreset, { sourcePath: params.presetPath });
  const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, { characterId: params.profile });
  const baseState = params.resetState || !input.state
    ? createInitialStoryState(params, stateIdFactory(), now())
    : input.state;

  const existingHistory = params.historyMessages ?? baseState.historyMessages;
  const cardInput = buildCardRuntimeInput({
    cardPath: params.cardPath,
    userName: params.userName,
    charName: params.charName,
    nextUserMessage: params.nextUserMessage,
    existingHistory,
    cwd: input.cwd,
    worldInfoScanText: params.worldInfoScanText,
  });

  const runtimeState = createDefaultRuntimeState({
    latestUserMessage: params.nextUserMessage,
    userName: params.userName,
    charName: params.charName,
    variables: params.variables ?? baseState.variables,
  });

  let runtimeResult: RuntimeTurnResult;
  let modelLabel = 'plan-only';

  if (params.returnMode === 'plan') {
    const plan = renderPromptPlan({
      bundle,
      profile,
      dynamicSlots: cardInput.dynamicSlots,
      runtimeState,
      historyMessages: cardInput.historyMessages,
      worldInfo: cardInput.worldInfo,
      generationType: 'normal',
    });
    runtimeResult = createDryRunResult(plan);
  } else {
    const providerBundle = await input.providerFactory({ providerMode: params.provider });
    modelLabel = providerBundle.modelLabel;
    runtimeResult = await runPresetAgentTurn({
      bundle,
      profile,
      dynamicSlots: cardInput.dynamicSlots,
      runtimeState,
      historyMessages: cardInput.historyMessages,
      worldInfo: cardInput.worldInfo,
      provider: providerBundle.provider,
      providerOptions: { model: modelLabel },
    });
  }

  const details: GenerateStoryDetails = {
    story: runtimeResult.output.text || undefined,
    returnMode: params.returnMode,
    stateId: baseState.stateId,
    presetPath: params.presetPath,
    cardPath: params.cardPath,
    profile: params.profile,
    provider: { mode: params.provider.mode, model: modelLabel },
    planSummary: createPlanSummary(runtimeResult),
    outputSummary: createOutputSummary(runtimeResult),
    runtimeResult,
  };

  const nextState = params.persistState && params.returnMode !== 'plan'
    ? updateStoryStateAfterTurn(baseState, params, runtimeResult, now())
    : undefined;

  return {
    toolResult: {
      content: [{ type: 'text', text: visibleText(runtimeResult.output.text || undefined, details) }],
      details,
      terminate: params.returnMode === 'story',
    },
    details,
    nextState,
  };
}
```

- [ ] **Step 4: Run generate tests and typecheck**

Run:

```bash
npx vitest run tests/pi-extension/generate.test.ts --reporter=dot
npm run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
jj describe -m "feat: execute preset2agent story generation"
jj new
```

---

## Task 6: Pi extension tool registration and commands

**Files:**
- Create: `.pi/extensions/preset2agent/index.ts`
- Test: `tests/pi-extension/index.test.ts`

- [ ] **Step 1: Write failing registration tests**

Create `tests/pi-extension/index.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import preset2agentExtension from '../../.pi/extensions/preset2agent/index.js';

describe('preset2agent extension entry point', () => {
  it('registers generate, get-state, reset tools and state command', () => {
    const tools: Array<{ name: string; description: string }> = [];
    const commands: string[] = [];
    const pi = {
      registerTool(tool: { name: string; description: string }) {
        tools.push(tool);
      },
      registerCommand(name: string) {
        commands.push(name);
      },
    };

    preset2agentExtension(pi as unknown as ExtensionAPI);

    expect(tools.map((tool) => tool.name)).toEqual([
      'preset2agent_generate_story',
      'preset2agent_get_story_state',
      'preset2agent_reset_story_state',
    ]);
    expect(commands).toEqual(['preset2agent-state']);
    expect(tools[0]!.description).toContain('Generate the next story response');
  });
});
```

- [ ] **Step 2: Run failing registration tests**

Run:

```bash
npx vitest run tests/pi-extension/index.test.ts --reporter=dot
```

Expected: FAIL with missing `.pi/extensions/preset2agent/index.js`.

- [ ] **Step 3: Implement extension entry point**

Create `.pi/extensions/preset2agent/index.ts`:

```ts
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { StringEnum } from '@earendil-works/pi-ai';
import { DEFAULT_EXTENSION_CONFIG } from './config.js';
import { executeGenerateStory } from './generate.js';
import { createOpenAIProviderFromOverride, getProviderModelLabel, resolvePiModelProvider } from './providers.js';
import { createStateSummary, resetStoryState, STORY_STATE_CUSTOM_TYPE } from './state.js';
import type { GenerateStoryParams, StoryRuntimeState } from './types.js';

const providerSchema = Type.Object({
  mode: StringEnum(['currentPiModel', 'piModel', 'openaiCompatible'] as const),
  provider: Type.Optional(Type.String()),
  model: Type.Optional(Type.String()),
  endpoint: Type.Optional(Type.String()),
  apiKeyEnv: Type.Optional(Type.String()),
  apiKey: Type.Optional(Type.String()),
});

const historyMessageSchema = Type.Object({
  role: StringEnum(['system', 'user', 'assistant'] as const),
  content: Type.String(),
});

function findLatestState(ctx: { sessionManager?: { getBranch?: () => unknown[] } }): StoryRuntimeState | undefined {
  const branch = ctx.sessionManager?.getBranch?.() ?? [];
  for (let index = branch.length - 1; index >= 0; index -= 1) {
    const entry = branch[index] as { type?: string; customType?: string; data?: unknown; message?: { toolName?: string; details?: unknown } };
    if (entry.type === 'custom' && entry.customType === STORY_STATE_CUSTOM_TYPE) {
      return entry.data as StoryRuntimeState;
    }
    if (entry.type === 'message' && entry.message?.toolName === 'preset2agent_generate_story') {
      const details = entry.message.details as { nextState?: StoryRuntimeState } | undefined;
      if (details?.nextState) return details.nextState;
    }
  }
  return undefined;
}

export default function preset2agentExtension(pi: ExtensionAPI) {
  let inMemoryState: StoryRuntimeState | undefined;

  pi.registerTool({
    name: 'preset2agent_generate_story',
    label: 'Preset2Agent Generate Story',
    description: 'Generate the next story response through the audited preset2agent runtime loop.',
    promptSnippet: 'Generate SillyTavern-preset story text through preset2agent runtime',
    promptGuidelines: [
      'Use preset2agent_generate_story when the user asks to continue the story using the configured SillyTavern preset.',
      'Call preset2agent_generate_story with the user story action as nextUserMessage; pass provider only when the user requests a specific model or endpoint.',
    ],
    parameters: Type.Object({
      nextUserMessage: Type.String(),
      presetPath: Type.Optional(Type.String()),
      cardPath: Type.Optional(Type.String()),
      profile: Type.Optional(Type.Number()),
      userName: Type.Optional(Type.String()),
      charName: Type.Optional(Type.String()),
      provider: Type.Optional(providerSchema),
      returnMode: Type.Optional(StringEnum(['story', 'details', 'plan'] as const)),
      persistState: Type.Optional(Type.Boolean()),
      resetState: Type.Optional(Type.Boolean()),
      historyMessages: Type.Optional(Type.Array(historyMessageSchema)),
      variables: Type.Optional(Type.Object({
        local: Type.Optional(Type.Record(Type.String(), Type.String())),
        global: Type.Optional(Type.Record(Type.String(), Type.String())),
        outlets: Type.Optional(Type.Record(Type.String(), Type.String())),
      })),
      worldInfoScanText: Type.Optional(Type.Array(Type.String())),
    }),
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const result = await executeGenerateStory({
        cwd: ctx.cwd,
        config: DEFAULT_EXTENSION_CONFIG,
        params: params as GenerateStoryParams,
        state: (params as GenerateStoryParams).resetState ? undefined : findLatestState(ctx) ?? inMemoryState,
        providerFactory: async ({ providerMode }) => {
          if (providerMode.mode === 'openaiCompatible') {
            return { provider: createOpenAIProviderFromOverride(providerMode), modelLabel: providerMode.model };
          }
          const provider = resolvePiModelProvider({
            provider: providerMode,
            currentModel: ctx.model,
            modelRegistry: ctx.modelRegistry,
            signal,
          });
          return { provider, modelLabel: getProviderModelLabel(providerMode) };
        },
      });

      if (result.nextState) {
        inMemoryState = result.nextState;
        pi.appendEntry(STORY_STATE_CUSTOM_TYPE, result.nextState);
      }

      return {
        ...result.toolResult,
        details: { ...result.toolResult.details, nextState: result.nextState },
      };
    },
  });

  pi.registerTool({
    name: 'preset2agent_get_story_state',
    label: 'Preset2Agent Get Story State',
    description: 'Inspect the persisted preset2agent story state.',
    parameters: Type.Object({
      includeHistory: Type.Optional(Type.Boolean()),
      includeVariables: Type.Optional(Type.Boolean()),
      includeLastTrace: Type.Optional(Type.Boolean()),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const state = findLatestState(ctx) ?? inMemoryState;
      const summary = state ? createStateSummary(state, params) : { historyLength: 0 };
      return { content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }], details: summary };
    },
  });

  pi.registerTool({
    name: 'preset2agent_reset_story_state',
    label: 'Preset2Agent Reset Story State',
    description: 'Reset the persisted preset2agent story state. Requires confirm="reset".',
    parameters: Type.Object({ confirm: Type.Literal('reset') }),
    async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
      const state = findLatestState(ctx) ?? inMemoryState;
      if (state) {
        inMemoryState = resetStoryState(state);
        pi.appendEntry(STORY_STATE_CUSTOM_TYPE, inMemoryState);
      } else {
        inMemoryState = undefined;
      }
      const summary = inMemoryState ? createStateSummary(inMemoryState, { includeHistory: false }) : { historyLength: 0 };
      return { content: [{ type: 'text', text: 'Preset2Agent story state reset.' }], details: summary };
    },
  });

  pi.registerCommand('preset2agent-state', {
    description: 'Show preset2agent story state summary',
    handler: async (_args, ctx) => {
      const state = findLatestState(ctx) ?? inMemoryState;
      const summary = state ? createStateSummary(state, { includeLastTrace: true }) : { historyLength: 0 };
      ctx.ui.notify(`Preset2Agent state: ${JSON.stringify(summary)}`, 'info');
    },
  });
}
```

- [ ] **Step 4: Run registration tests and typecheck**

Run:

```bash
npx vitest run tests/pi-extension/index.test.ts --reporter=dot
npm run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
jj describe -m "feat: register preset2agent pi extension tools"
jj new
```

---

## Task 7: End-to-end extension tests and manual smoke

**Files:**
- Modify: `tests/pi-extension/generate.test.ts`
- Modify: `docs/superpowers/specs/2026-05-19-preset2agent-pi-extension-design.md`
- Serena memory: `implementation/preset2agent-pi-extension`

- [ ] **Step 1: Add two-turn persistence test**

Append to `tests/pi-extension/generate.test.ts`:

```ts
it('continues from persisted state on the second generation', async () => {
  const first = await executeGenerateStory({
    cwd: process.cwd(),
    config: DEFAULT_EXTENSION_CONFIG,
    params: { nextUserMessage: 'First step.' },
    state: undefined,
    providerFactory: async () => ({ provider: provider('First story'), modelLabel: 'audit-model' }),
    now: () => '2026-05-19T00:00:00.000Z',
    stateIdFactory: () => 'state-1',
  });

  const second = await executeGenerateStory({
    cwd: process.cwd(),
    config: DEFAULT_EXTENSION_CONFIG,
    params: { nextUserMessage: 'Second step.' },
    state: first.nextState,
    providerFactory: async () => ({ provider: provider('Second story'), modelLabel: 'audit-model' }),
    now: () => '2026-05-19T00:01:00.000Z',
    stateIdFactory: () => 'state-2',
  });

  expect(second.nextState!.historyMessages.map((message) => message.content)).toContain('First story');
  expect(second.nextState!.historyMessages.at(-1)).toEqual({ role: 'assistant', content: 'Second story' });
});
```

- [ ] **Step 2: Run all extension tests**

Run:

```bash
npx vitest run tests/pi-extension --reporter=dot
```

Expected: PASS.

- [ ] **Step 3: Run full verification**

Run:

```bash
npm run typecheck
npm test
npm run build
```

Expected: PASS.

- [ ] **Step 4: Manual reload smoke test**

Run from the project root in an interactive Pi session:

```txt
/reload
```

Expected: Pi reloads extensions and `preset2agent_generate_story` is available in the tool list.

If the environment is non-interactive, run this static smoke check instead:

```bash
npx tsx -e "import('./.pi/extensions/preset2agent/index.ts').then(() => console.log('extension import ok'))"
```

Expected output:

```txt
extension import ok
```

- [ ] **Step 5: Append implementation results to spec**

Append to `docs/superpowers/specs/2026-05-19-preset2agent-pi-extension-design.md`:

```md
## Implementation Results — 2026-05-19

Implemented project-local Pi extension files:

- `.pi/extensions/preset2agent/config.json`
- `.pi/extensions/preset2agent/types.ts`
- `.pi/extensions/preset2agent/config.ts`
- `.pi/extensions/preset2agent/state.ts`
- `.pi/extensions/preset2agent/providers.ts`
- `.pi/extensions/preset2agent/card.ts`
- `.pi/extensions/preset2agent/generate.ts`
- `.pi/extensions/preset2agent/index.ts`

Tools:

- `preset2agent_generate_story`
- `preset2agent_get_story_state`
- `preset2agent_reset_story_state`

Verification:

- `npx vitest run tests/pi-extension --reporter=dot`: record the exact passing file and test counts from the terminal output.
- `npm run typecheck`: record `passed` after the command exits successfully.
- `npm test`: record the exact passing file and test counts from the terminal output.
- `npm run build`: record `passed` after the command exits successfully.
- Extension import or `/reload` smoke: record `passed` after the command exits successfully.

Deviations:

- Add one bullet for each concrete deviation from this plan. If execution follows the plan exactly, add `None observed` as the only bullet.
```

- [ ] **Step 6: Write Serena memory**

Write memory `implementation/preset2agent-pi-extension`:

```md
# Preset2Agent Pi extension — 2026-05-19

Implemented project-local extension, tools, provider modes, state model, tests, verification results, and deviations.
```

- [ ] **Step 7: Final review**

Dispatch reviewer with:

```txt
Review preset2agent Pi extension implementation. Focus on extension API correctness, tool schemas, provider adapter behavior, state persistence, branch safety, return modes, tests, and docs. Verification passed: extension tests, typecheck, full tests, build, import/reload smoke.
```

Address Critical and Important findings with failing tests first.

- [ ] **Step 8: Commit**

```bash
jj describe -m "feat: add preset2agent pi extension tools"
jj new
```

---

## Self-review checklist

- Spec coverage: tools, config, provider modes, state persistence, return modes, tests, and manual verification map to tasks above.
- Source preservation: the extension calls existing `runPresetAgentTurn` and does not alter parser/render/compiler behavior.
- Type consistency: `ProviderOverride`, `StoryRuntimeState`, and `GenerateStoryDetails` are defined once in `.pi/extensions/preset2agent/types.ts` and reused across helpers.
- Test granularity: each implementation task starts with a failing test and ends with focused tests plus typecheck.
- Integration safety: Pi entry point is thin; pure helpers carry behavior and are tested directly.
