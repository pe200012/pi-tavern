# Phase 5 Agent Runtime Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an executable runtime turn that renders a ST-compatible `PromptPlan`, sends the exact payload through a provider adapter, parses the model output, writes variable patches into runtime state, and emits a replayable runtime trace.

**Architecture:** Keep the source-preserving compiler path intact. Add a runtime layer beside it: provider interfaces in `src/provider.ts`, state patching in `src/runtime-state.ts`, turn orchestration in `src/runtime.ts`, and CLI execution in `src/run-cli.ts`. The runtime consumes existing parser/render/world-info/output-parser APIs and records every side effect in a structured artifact.

**Tech Stack:** TypeScript ESM, Vitest, Node 20 `fetch`, existing `PromptPlan`, `GenerationTrace`, `OutputParseResult`, Jujutsu.

---

## File map

- Create `src/provider.ts` — provider request/response contracts plus OpenAI-compatible chat-completions adapter.
- Create `src/runtime-state.ts` — immutable application of `VariablePatch[]` to `RuntimeState`.
- Create `src/runtime.ts` — `runPresetAgentTurn` orchestration and runtime trace artifact.
- Create `src/run-cli.ts` — command-line execution using a mock response or an OpenAI-compatible endpoint.
- Modify `src/types.ts` — exported runtime types.
- Modify `src/index.ts` — export provider/runtime modules.
- Modify `package.json` — add `preset2agent:run` script.
- Create `tests/provider.test.ts` — provider adapter request/response behavior.
- Create `tests/runtime-state.test.ts` — variable patch writeback tests.
- Create `tests/runtime.test.ts` — end-to-end runtime turn tests with a deterministic provider.
- Create `tests/run-cli.test.ts` — CLI smoke tests using `--mock-response`.
- Modify `docs/superpowers/specs/2026-05-18-preset2agent-design.md` — append Phase 5 implementation results after verification.

---

## Task 1: Runtime type contract

**Files:**
- Modify: `src/types.ts`
- Modify: `src/index.ts`
- Test: `tests/runtime.test.ts`

- [ ] **Step 1: Write the failing type-facing runtime test**

Add the first test to `tests/runtime.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDefaultRuntimeState } from '../src/macro.js';
import { parsePreset } from '../src/parser.js';
import { selectPromptOrderProfile } from '../src/profile.js';
import { runPresetAgentTurn } from '../src/runtime.js';
import { readSamplePreset, sampleFiles } from './fixtures.js';

function xiajinBundle() {
  const raw = readSamplePreset('xiajin');
  const bundle = parsePreset(raw, { sourcePath: sampleFiles.xiajin });
  const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
    characterId: 100001,
  });
  return { bundle, profile };
}

describe('runPresetAgentTurn', () => {
  it('returns plan, provider request, parsed output, state, and runtime trace', async () => {
    const { bundle, profile } = xiajinBundle();
    const runtimeState = createDefaultRuntimeState({
      userName: 'User',
      charName: 'Seraphina',
      latestUserMessage: 'We entered Eldoria.',
    });

    const result = await runPresetAgentTurn({
      bundle,
      profile,
      runtimeState,
      provider: {
        name: 'test-provider',
        async complete(request) {
          return {
            id: 'test-response',
            model: request.model,
            text: '<StatusBlock>地点：Eldoria</StatusBlock> {{setvar::mood::calm}}',
            raw: { ok: true },
            usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
          };
        },
      },
      providerOptions: { model: 'audit-model' },
      historyMessages: [
        { role: 'user', content: 'We entered Eldoria.', sourceNodeIds: ['history:user'], slot: 'relative' },
      ],
    });

    expect(result.plan.messages.length).toBeGreaterThan(0);
    expect(result.providerRequest.model).toBe('audit-model');
    expect(result.providerRequest.messages).toEqual(result.plan.messages.map(({ role, content }) => ({ role, content })));
    expect(result.output.text).toContain('<StatusBlock>');
    expect(result.output.statusBlocks[0]!.content).toBe('地点：Eldoria');
    expect(result.stateAfter.variables.local.mood).toBe('calm');
    expect(result.trace.provider.name).toBe('test-provider');
    expect(result.trace.output.variablePatchCount).toBe(1);
  });
});
```

- [ ] **Step 2: Run the target test and confirm the missing module failure**

Run:

```bash
npx vitest run tests/runtime.test.ts --reporter=dot
```

Expected: FAIL with module resolution for `../src/runtime.js`.

- [ ] **Step 3: Add runtime-facing types to `src/types.ts`**

Append these exports near the runtime/output types section:

```ts
export type ProviderMessage = {
  role: NormalizedRole;
  content: string;
};

export type ProviderRequest = {
  model: string;
  messages: ProviderMessage[];
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  stream: boolean;
  metadata: {
    presetName: string;
    profileId: number;
    generationType: GenerationType;
  };
};

export type ProviderUsage = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
};

export type ProviderResponse = {
  id: string;
  model: string;
  text: string;
  raw: unknown;
  usage?: ProviderUsage;
};

export type ChatCompletionProvider = {
  name: string;
  complete(request: ProviderRequest): Promise<ProviderResponse>;
};

export type RuntimeOutputTrace = {
  textLength: number;
  statusBlockCount: number;
  actionOptionCount: number;
  variablePatchCount: number;
};

export type RuntimeProviderTrace = {
  name: string;
  model: string;
  messageCount: number;
  responseId: string;
  usage?: ProviderUsage;
};

export type RuntimeTrace = {
  provider: RuntimeProviderTrace;
  output: RuntimeOutputTrace;
  generationTrace: GenerationTrace;
};

export type RuntimeTurnResult = {
  plan: PromptPlan;
  providerRequest: ProviderRequest;
  providerResponse: ProviderResponse;
  output: OutputParseResult;
  stateAfter: RuntimeState;
  trace: RuntimeTrace;
};
```

- [ ] **Step 4: Export future runtime modules from `src/index.ts`**

Add:

```ts
export * from './provider.js';
export * from './runtime-state.js';
export * from './runtime.js';
```

- [ ] **Step 5: Run typecheck and keep the planned missing implementation failure visible**

Run:

```bash
npm run typecheck
```

Expected: FAIL until `src/runtime.ts` exists in Task 3.

---

## Task 2: Provider adapter

**Files:**
- Create: `src/provider.ts`
- Create: `tests/provider.test.ts`

- [ ] **Step 1: Write failing provider adapter tests**

Create `tests/provider.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createOpenAICompatibleProvider } from '../src/provider.js';
import type { ProviderRequest } from '../src/types.js';

function request(): ProviderRequest {
  return {
    model: 'audit-model',
    messages: [{ role: 'user', content: 'hello' }],
    temperature: 1,
    topP: 1,
    maxTokens: 128,
    stream: false,
    metadata: { presetName: 'preset', profileId: 100001, generationType: 'normal' },
  };
}

describe('createOpenAICompatibleProvider', () => {
  it('posts chat completion payload and extracts message content', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const provider = createOpenAICompatibleProvider({
      name: 'openai-compatible',
      endpoint: 'http://127.0.0.1:8020/v1/chat/completions',
      apiKey: 'secret',
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), init: init! });
        return new Response(JSON.stringify({
          id: 'resp-1',
          model: 'audit-model',
          choices: [{ message: { content: 'model output' } }],
          usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      },
    });

    const response = await provider.complete(request());

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('http://127.0.0.1:8020/v1/chat/completions');
    expect(calls[0]!.init.method).toBe('POST');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer secret');
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({
      model: 'audit-model',
      messages: [{ role: 'user', content: 'hello' }],
      temperature: 1,
      top_p: 1,
      max_tokens: 128,
      stream: false,
    });
    expect(response.text).toBe('model output');
    expect(response.usage).toEqual({ promptTokens: 3, completionTokens: 2, totalTokens: 5 });
  });

  it('throws a descriptive error for non-2xx responses', async () => {
    const provider = createOpenAICompatibleProvider({
      endpoint: 'http://127.0.0.1:8020/v1/chat/completions',
      fetchImpl: async () => new Response('bad gateway', { status: 502 }),
    });

    await expect(provider.complete(request())).rejects.toThrow(
      'OpenAI-compatible provider request failed: 502 bad gateway',
    );
  });
});
```

- [ ] **Step 2: Run provider tests and confirm module failure**

Run:

```bash
npx vitest run tests/provider.test.ts --reporter=dot
```

Expected: FAIL with module resolution for `../src/provider.js`.

- [ ] **Step 3: Implement `src/provider.ts`**

Create `src/provider.ts`:

```ts
import type {
  ChatCompletionProvider,
  ProviderRequest,
  ProviderResponse,
  ProviderUsage,
} from './types.js';

export type OpenAICompatibleProviderOptions = {
  name?: string;
  endpoint: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
};

type OpenAIChatCompletionResponse = {
  id?: string;
  model?: string;
  choices?: Array<{ message?: { content?: string }; text?: string }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
};

function mapUsage(usage: OpenAIChatCompletionResponse['usage']): ProviderUsage | undefined {
  if (!usage) return undefined;
  return {
    promptTokens: usage.prompt_tokens,
    completionTokens: usage.completion_tokens,
    totalTokens: usage.total_tokens,
  };
}

export function createOpenAICompatibleProvider(
  options: OpenAICompatibleProviderOptions,
): ChatCompletionProvider {
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    name: options.name ?? 'openai-compatible',
    async complete(request: ProviderRequest): Promise<ProviderResponse> {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`;

      const response = await fetchImpl(options.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: request.model,
          messages: request.messages,
          temperature: request.temperature,
          top_p: request.topP,
          max_tokens: request.maxTokens,
          stream: request.stream,
        }),
      });

      const bodyText = await response.text();
      if (!response.ok) {
        throw new Error(`OpenAI-compatible provider request failed: ${response.status} ${bodyText}`);
      }

      const raw = JSON.parse(bodyText) as OpenAIChatCompletionResponse;
      const text = raw.choices?.[0]?.message?.content ?? raw.choices?.[0]?.text ?? '';

      return {
        id: raw.id ?? 'openai-compatible-response',
        model: raw.model ?? request.model,
        text,
        raw,
        usage: mapUsage(raw.usage),
      };
    },
  };
}
```

- [ ] **Step 4: Run provider tests**

Run:

```bash
npx vitest run tests/provider.test.ts --reporter=dot
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
jj describe -m "feat: add chat completion provider adapter"
jj new
```

---

## Task 3: Runtime state writeback

**Files:**
- Create: `src/runtime-state.ts`
- Create: `tests/runtime-state.test.ts`

- [ ] **Step 1: Write failing state writeback tests**

Create `tests/runtime-state.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDefaultRuntimeState } from '../src/macro.js';
import { applyVariablePatches } from '../src/runtime-state.js';
import type { VariablePatch } from '../src/types.js';

describe('applyVariablePatches', () => {
  it('applies local and global variable patches immutably', () => {
    const state = createDefaultRuntimeState({
      variables: {
        local: { mood: 'tense' },
        global: { arc: 'one' },
        outlets: { facts: 'kept' },
      },
    });
    const patches: VariablePatch[] = [
      { raw: '{{setvar::mood::calm}}', scope: 'local', key: 'mood', value: 'calm' },
      { raw: '{{setglobalvar::arc::two}}', scope: 'global', key: 'arc', value: 'two' },
    ];

    const next = applyVariablePatches(state, patches);

    expect(next.variables.local.mood).toBe('calm');
    expect(next.variables.global.arc).toBe('two');
    expect(next.variables.outlets.facts).toBe('kept');
    expect(state.variables.local.mood).toBe('tense');
    expect(state.variables.global.arc).toBe('one');
  });
});
```

- [ ] **Step 2: Run state tests and confirm module failure**

Run:

```bash
npx vitest run tests/runtime-state.test.ts --reporter=dot
```

Expected: FAIL with module resolution for `../src/runtime-state.js`.

- [ ] **Step 3: Implement `src/runtime-state.ts`**

Create `src/runtime-state.ts`:

```ts
import type { RuntimeState, VariablePatch } from './types.js';

export function applyVariablePatches(
  state: RuntimeState,
  patches: VariablePatch[],
): RuntimeState {
  const next: RuntimeState = structuredClone(state);

  for (const patch of patches) {
    if (patch.scope === 'global') {
      next.variables.global[patch.key] = patch.value;
    } else {
      next.variables.local[patch.key] = patch.value;
    }
  }

  return next;
}
```

- [ ] **Step 4: Run state tests**

Run:

```bash
npx vitest run tests/runtime-state.test.ts --reporter=dot
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
jj describe -m "feat: apply runtime variable patches"
jj new
```

---

## Task 4: Runtime turn orchestration

**Files:**
- Create: `src/runtime.ts`
- Modify: `tests/runtime.test.ts`

- [ ] **Step 1: Extend failing runtime tests for request shape and trace**

Add this test to `tests/runtime.test.ts`:

```ts
it('uses rendered model settings in the provider request', async () => {
  const { bundle, profile } = xiajinBundle();
  const seenModels: string[] = [];

  const result = await runPresetAgentTurn({
    bundle,
    profile,
    runtimeState: createDefaultRuntimeState({ userName: 'User', charName: 'Seraphina' }),
    provider: {
      name: 'capture-provider',
      async complete(request) {
        seenModels.push(request.model);
        return { id: 'resp-2', model: request.model, text: 'plain output', raw: {} };
      },
    },
    providerOptions: { model: 'audit-model', stream: false },
  });

  expect(seenModels).toEqual(['audit-model']);
  expect(result.providerRequest.temperature).toBe(1);
  expect(result.providerRequest.topP).toBe(1);
  expect(result.providerRequest.maxTokens).toBe(32000);
  expect(result.trace.provider.messageCount).toBe(result.plan.messages.length);
  expect(result.trace.output.textLength).toBe('plain output'.length);
});
```

- [ ] **Step 2: Run runtime tests and confirm implementation failure**

Run:

```bash
npx vitest run tests/runtime.test.ts --reporter=dot
```

Expected: FAIL until `runPresetAgentTurn` exists.

- [ ] **Step 3: Implement `src/runtime.ts`**

Create `src/runtime.ts`:

```ts
import { parseOutput } from './output-parser.js';
import { renderPromptPlan } from './render.js';
import { applyVariablePatches } from './runtime-state.js';
import type {
  ChatCompletionProvider,
  DynamicPromptSlots,
  GenerationType,
  PresetBundle,
  PromptMessage,
  PromptOrderProfile,
  ProviderRequest,
  RuntimeState,
  RuntimeTrace,
  RuntimeTurnResult,
  WorldInfoInput,
} from './types.js';

export type RuntimeProviderOptions = {
  model: string;
  stream?: boolean;
};

export type RunPresetAgentTurnInput = {
  bundle: PresetBundle;
  profile: PromptOrderProfile;
  runtimeState: RuntimeState;
  provider: ChatCompletionProvider;
  providerOptions: RuntimeProviderOptions;
  dynamicSlots?: DynamicPromptSlots;
  historyMessages?: PromptMessage[];
  worldInfo?: WorldInfoInput;
  generationType?: GenerationType;
};

function buildProviderRequest(input: {
  plan: RuntimeTurnResult['plan'];
  model: string;
  stream: boolean;
}): ProviderRequest {
  const { plan, model, stream } = input;
  return {
    model,
    messages: plan.messages.map(({ role, content }) => ({ role, content })),
    temperature: plan.budget ? plan.meta && undefined : undefined,
    topP: undefined,
    maxTokens: undefined,
    stream,
    metadata: {
      presetName: plan.meta.presetName,
      profileId: plan.meta.profileId,
      generationType: plan.meta.generationType,
    },
  };
}
```

Replace the temporary `buildProviderRequest` body with this complete implementation in the same step:

```ts
function buildProviderRequest(input: {
  plan: RuntimeTurnResult['plan'];
  bundle: PresetBundle;
  model: string;
  stream: boolean;
}): ProviderRequest {
  const { plan, bundle, model, stream } = input;
  return {
    model,
    messages: plan.messages.map(({ role, content }) => ({ role, content })),
    temperature: bundle.modelSettings.temperature,
    topP: bundle.modelSettings.topP,
    maxTokens: bundle.modelSettings.maxOutputTokens,
    stream,
    metadata: {
      presetName: plan.meta.presetName,
      profileId: plan.meta.profileId,
      generationType: plan.meta.generationType,
    },
  };
}

function buildRuntimeTrace(input: {
  provider: ChatCompletionProvider;
  request: ProviderRequest;
  response: RuntimeTurnResult['providerResponse'];
  output: RuntimeTurnResult['output'];
  plan: RuntimeTurnResult['plan'];
}): RuntimeTrace {
  return {
    provider: {
      name: input.provider.name,
      model: input.request.model,
      messageCount: input.request.messages.length,
      responseId: input.response.id,
      usage: input.response.usage,
    },
    output: {
      textLength: input.output.text.length,
      statusBlockCount: input.output.statusBlocks.length,
      actionOptionCount: input.output.actionOptions.length,
      variablePatchCount: input.output.variablePatches.length,
    },
    generationTrace: input.plan.trace,
  };
}

export async function runPresetAgentTurn(
  input: RunPresetAgentTurnInput,
): Promise<RuntimeTurnResult> {
  const plan = renderPromptPlan({
    bundle: input.bundle,
    profile: input.profile,
    dynamicSlots: input.dynamicSlots,
    runtimeState: input.runtimeState,
    historyMessages: input.historyMessages,
    worldInfo: input.worldInfo,
    generationType: input.generationType ?? 'normal',
  });

  const providerRequest = buildProviderRequest({
    plan,
    bundle: input.bundle,
    model: input.providerOptions.model,
    stream: input.providerOptions.stream ?? false,
  });

  const providerResponse = await input.provider.complete(providerRequest);
  const output = parseOutput(providerResponse.text);
  const stateAfter = applyVariablePatches(input.runtimeState, output.variablePatches);
  const trace = buildRuntimeTrace({
    provider: input.provider,
    request: providerRequest,
    response: providerResponse,
    output,
    plan,
  });

  return {
    plan,
    providerRequest,
    providerResponse,
    output,
    stateAfter,
    trace,
  };
}
```

- [ ] **Step 4: Run runtime tests**

Run:

```bash
npx vitest run tests/runtime.test.ts --reporter=dot
```

Expected: PASS.

- [ ] **Step 5: Run focused suite**

Run:

```bash
npx vitest run tests/runtime.test.ts tests/runtime-state.test.ts tests/provider.test.ts --reporter=dot
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
jj describe -m "feat: run preset agent turn"
jj new
```

---

## Task 5: Runtime validation and critic hooks

**Files:**
- Modify: `src/types.ts`
- Modify: `src/runtime.ts`
- Modify: `tests/runtime.test.ts`

- [ ] **Step 1: Add failing tests for validators and critics**

Append to `tests/runtime.test.ts`:

```ts
it('runs validators and critics against parsed output', async () => {
  const { bundle, profile } = xiajinBundle();
  const calls: string[] = [];

  const result = await runPresetAgentTurn({
    bundle,
    profile,
    runtimeState: createDefaultRuntimeState({ userName: 'User', charName: 'Seraphina' }),
    provider: {
      name: 'test-provider',
      async complete(request) {
        return { id: 'resp-3', model: request.model, text: 'short', raw: {} };
      },
    },
    providerOptions: { model: 'audit-model' },
    validators: [
      {
        name: 'min-length',
        check(output) {
          calls.push('validator');
          return output.text.length >= 10
            ? { name: 'min-length', status: 'pass' }
            : { name: 'min-length', status: 'fail', message: 'Output shorter than 10 characters' };
        },
      },
    ],
    critics: [
      {
        name: 'style-critic',
        review(output) {
          calls.push('critic');
          return { name: 'style-critic', status: 'pass', message: `reviewed ${output.text.length} chars` };
        },
      },
    ],
  });

  expect(calls).toEqual(['validator', 'critic']);
  expect(result.trace.reviews).toEqual([
    { name: 'min-length', kind: 'validator', status: 'fail', message: 'Output shorter than 10 characters' },
    { name: 'style-critic', kind: 'critic', status: 'pass', message: 'reviewed 5 chars' },
  ]);
});
```

- [ ] **Step 2: Add review types to `src/types.ts`**

```ts
export type RuntimeReviewStatus = 'pass' | 'fail' | 'warn';

export type RuntimeReviewResult = {
  name: string;
  status: RuntimeReviewStatus;
  message?: string;
};

export type RuntimeReviewTrace = RuntimeReviewResult & {
  kind: 'validator' | 'critic';
};

export type RuntimeValidator = {
  name: string;
  check(output: OutputParseResult, plan: PromptPlan): RuntimeReviewResult | Promise<RuntimeReviewResult>;
};

export type RuntimeCritic = {
  name: string;
  review(output: OutputParseResult, plan: PromptPlan): RuntimeReviewResult | Promise<RuntimeReviewResult>;
};
```

Extend `RuntimeTrace`:

```ts
reviews: RuntimeReviewTrace[];
```

- [ ] **Step 3: Extend `RunPresetAgentTurnInput` and implementation**

Add imports in `src/runtime.ts`:

```ts
  RuntimeCritic,
  RuntimeReviewTrace,
  RuntimeValidator,
```

Extend input:

```ts
  validators?: RuntimeValidator[];
  critics?: RuntimeCritic[];
```

Add helper:

```ts
async function runReviews(input: {
  validators: RuntimeValidator[];
  critics: RuntimeCritic[];
  output: RuntimeTurnResult['output'];
  plan: RuntimeTurnResult['plan'];
}): Promise<RuntimeReviewTrace[]> {
  const traces: RuntimeReviewTrace[] = [];

  for (const validator of input.validators) {
    const result = await validator.check(input.output, input.plan);
    traces.push({ ...result, name: result.name || validator.name, kind: 'validator' });
  }

  for (const critic of input.critics) {
    const result = await critic.review(input.output, input.plan);
    traces.push({ ...result, name: result.name || critic.name, kind: 'critic' });
  }

  return traces;
}
```

Call before trace build:

```ts
  const reviews = await runReviews({
    validators: input.validators ?? [],
    critics: input.critics ?? [],
    output,
    plan,
  });
```

Add `reviews` into `buildRuntimeTrace` input and returned trace.

- [ ] **Step 4: Run runtime tests**

Run:

```bash
npx vitest run tests/runtime.test.ts --reporter=dot
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
jj describe -m "feat: add runtime validation reviews"
jj new
```

---

## Task 6: Runtime CLI

**Files:**
- Create: `src/run-cli.ts`
- Modify: `package.json`
- Create: `tests/run-cli.test.ts`

- [ ] **Step 1: Write failing CLI tests**

Create `tests/run-cli.test.ts`:

```ts
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sampleFiles } from './fixtures.js';

describe('runtime CLI', () => {
  it('runs one turn with a mock response and writes runtime result JSON', () => {
    const tmpDir = mkdtempSync(resolve(tmpdir(), 'preset2agent-runtime-cli-'));
    try {
      const resultPath = resolve(tmpDir, 'runtime-result.json');

      execFileSync(
        'npx',
        [
          'tsx',
          'src/run-cli.ts',
          '--preset', sampleFiles.xiajin,
          '--profile', '100001',
          '--out', resultPath,
          '--user', 'User',
          '--char', 'Seraphina',
          '--latest-user-message', 'We entered Eldoria.',
          '--model', 'audit-model',
          '--mock-response', '<StatusBlock>地点：Eldoria</StatusBlock> {{setvar::mood::calm}}',
        ],
        { cwd: process.cwd(), stdio: 'pipe' },
      );

      expect(existsSync(resultPath)).toBe(true);
      const result = JSON.parse(readFileSync(resultPath, 'utf8'));
      expect(result.providerRequest.model).toBe('audit-model');
      expect(result.output.statusBlocks).toHaveLength(1);
      expect(result.stateAfter.variables.local.mood).toBe('calm');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
```

- [ ] **Step 2: Run CLI test and confirm missing file failure**

Run:

```bash
npx vitest run tests/run-cli.test.ts --reporter=dot
```

Expected: FAIL until `src/run-cli.ts` exists.

- [ ] **Step 3: Implement `src/run-cli.ts`**

Create a CLI mirroring `src/cli.ts` argument style. Core implementation:

```ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createDefaultRuntimeState } from './macro.js';
import { parsePreset } from './parser.js';
import { createOpenAICompatibleProvider } from './provider.js';
import { selectPromptOrderProfile } from './profile.js';
import { runPresetAgentTurn } from './runtime.js';
import type { ChatCompletionProvider, RawPreset } from './types.js';

type RunCliArgs = {
  preset: string;
  profile?: number;
  out: string;
  latestUserMessage: string;
  userName: string;
  charName: string;
  model: string;
  mockResponse?: string;
  endpoint?: string;
  apiKey?: string;
};

function parseArgs(argv: string[]): RunCliArgs {
  const raw: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    const value = argv[i + 1];
    if (!key?.startsWith('--') || value === undefined) {
      throw new Error(`Invalid CLI arguments: ${argv.join(' ')}`);
    }
    raw[key.slice(2)] = value;
  }

  if (!raw.preset) throw new Error('Missing required argument: --preset');
  if (!raw.out) throw new Error('Missing required argument: --out');
  if (!raw.model) throw new Error('Missing required argument: --model');

  return {
    preset: raw.preset,
    profile: raw.profile === undefined ? undefined : Number(raw.profile),
    out: raw.out,
    latestUserMessage: raw['latest-user-message'] ?? '',
    userName: raw.user ?? 'User',
    charName: raw.char ?? 'Assistant',
    model: raw.model,
    mockResponse: raw['mock-response'],
    endpoint: raw.endpoint,
    apiKey: raw['api-key'],
  };
}

function createProvider(args: RunCliArgs): ChatCompletionProvider {
  if (args.mockResponse !== undefined) {
    return {
      name: 'mock-provider',
      async complete(request) {
        return { id: 'mock-response', model: request.model, text: args.mockResponse!, raw: { mock: true } };
      },
    };
  }

  if (!args.endpoint) throw new Error('Missing required argument: --endpoint when --mock-response is absent');
  return createOpenAICompatibleProvider({ endpoint: args.endpoint, apiKey: args.apiKey });
}

export async function main(argv: string[]): Promise<void> {
  const args = parseArgs(argv);
  const presetPath = resolve(process.cwd(), args.preset);
  const raw = JSON.parse(readFileSync(presetPath, 'utf8')) as RawPreset;
  const bundle = parsePreset(raw, { sourcePath: args.preset });
  const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, { characterId: args.profile });
  const runtimeState = createDefaultRuntimeState({
    latestUserMessage: args.latestUserMessage,
    userName: args.userName,
    charName: args.charName,
  });

  const result = await runPresetAgentTurn({
    bundle,
    profile,
    runtimeState,
    provider: createProvider(args),
    providerOptions: { model: args.model },
    historyMessages: args.latestUserMessage
      ? [{ role: 'user', content: args.latestUserMessage, sourceNodeIds: ['cli:latest-user-message'], slot: 'relative' }]
      : [],
  });

  const outPath = resolve(process.cwd(), args.out);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
```

- [ ] **Step 4: Add package script**

Modify `package.json`:

```json
"preset2agent:run": "tsx src/run-cli.ts"
```

- [ ] **Step 5: Run CLI test**

Run:

```bash
npx vitest run tests/run-cli.test.ts --reporter=dot
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
jj describe -m "feat: add runtime CLI"
jj new
```

---

## Task 7: ST audit runtime regression

**Files:**
- Modify: `tests/runtime.test.ts`
- Modify: `.audit/st/generate-preset2agent-audit.ts`
- Modify: `.audit/st/compare-st-preset2agent.py`

- [ ] **Step 1: Add runtime audit regression test**

Append to `tests/runtime.test.ts` using existing Seraphina helpers from Phase 4 tests. The test asserts that the provider sees the same messages as `renderPromptPlan` and records the request in the runtime result:

```ts
it('sends the ST-compatible messages from the Seraphina audit case to the provider', async () => {
  const { bundle, profile } = xiajinBundle();
  const seen: Array<{ role: string; content: string }[]> = [];

  const result = await runPresetAgentTurn({
    bundle,
    profile,
    runtimeState: createDefaultRuntimeState({
      userName: 'User',
      charName: 'Seraphina',
      latestUserMessage: 'We entered Eldoria and found the glade.',
    }),
    provider: {
      name: 'capture-provider',
      async complete(request) {
        seen.push(request.messages);
        return { id: 'audit-runtime-response', model: request.model, text: 'AUDIT_FAKE_RESPONSE', raw: {} };
      },
    },
    providerOptions: { model: 'audit-model' },
    historyMessages: [
      { role: 'assistant', content: '*You wake with a start, recalling the events that led you deep into the forest and the beasts that assailed you.', sourceNodeIds: ['test:first_mes'], slot: 'relative' },
      { role: 'user', content: 'We entered Eldoria and found the glade.', sourceNodeIds: ['test:user'], slot: 'relative' },
    ],
  });

  expect(seen).toHaveLength(1);
  expect(seen[0]).toEqual(result.providerRequest.messages);
  expect(result.providerRequest.messages.at(-1)).toEqual({
    role: 'user',
    content: '<｜Assistant｜></think>好的，我已就位。我准备据<最新互动>开始创作。<｜end▁of▁sentence｜><｜User｜>正式开始本次任务。',
  });
});
```

Use the full Seraphina first message from the card in the final implementation test by reading `default_Seraphina.png`, matching the Phase 4 helper pattern.

- [ ] **Step 2: Extend audit generator to emit runtime result**

In `.audit/st/generate-preset2agent-audit.ts`, add a deterministic provider and write `.audit/st/preset2agent-runtime-result.json`:

```ts
const runtimeResult = await runPresetAgentTurn({
  ...baseInput(),
  provider: {
    name: 'audit-provider',
    async complete(request) {
      return { id: 'audit-runtime-response', model: request.model, text: 'AUDIT_FAKE_RESPONSE', raw: { request } };
    },
  },
  providerOptions: { model: 'audit-model' },
});
writeJson('preset2agent-runtime-result.json', runtimeResult);
```

- [ ] **Step 3: Extend audit comparison script**

In `.audit/st/compare-st-preset2agent.py`, compare `runtimeResult['providerRequest']['messages']` with ST messages and print:

```py
runtime_messages = json.load(open(root / 'preset2agent-runtime-result.json'))['providerRequest']['messages']
runtime_rows = compare_seq(st_messages, runtime_messages)
runtime_exact = sum(1 for row in runtime_rows if row['roleContentEqual'])
diagnostics['counts']['preset2agentRuntime'] = len(runtime_messages)
diagnostics['exactRuntimeRoleContentByIndex'] = runtime_exact
```

- [ ] **Step 4: Run audit comparison**

Run:

```bash
npx tsx .audit/st/generate-preset2agent-audit.ts
python3 .audit/st/compare-st-preset2agent.py
```

Expected:

```text
exactRoleContentByIndex 25/25
exactRuntimeRoleContentByIndex 25/25
allRoleContentEqual True
```

- [ ] **Step 5: Commit**

```bash
jj describe -m "test: add runtime audit regression"
jj new
```

---

## Task 8: Final verification and documentation

**Files:**
- Modify: `docs/superpowers/specs/2026-05-18-preset2agent-design.md`
- Create or update: `docs/superpowers/reports/2026-05-19-sillytavern-generation-audit.md`
- Serena memory: `implementation/preset2agent-phase5-runtime-loop`

- [ ] **Step 1: Run verification**

```bash
npm run typecheck
npm test
npm run build
npx tsx .audit/st/generate-preset2agent-audit.ts
python3 .audit/st/compare-st-preset2agent.py
jj status
```

Expected:

- TypeScript: pass.
- Vitest: all test files pass.
- Build: pass.
- Audit compare: native 25/25 and runtime 25/25.
- `jj status`: current working copy empty after final `jj new`.

- [ ] **Step 2: Append Phase 5 Implementation Results to the design spec**

Add:

```md
## Phase 5 Implementation Results — 2026-05-19

Runtime loop implemented:

- `runPresetAgentTurn` renders a ST-compatible `PromptPlan`, builds a provider request, calls a `ChatCompletionProvider`, parses output, applies variable patches, and returns `RuntimeTurnResult`.
- `createOpenAICompatibleProvider` supports OpenAI-compatible Chat Completion endpoints with explicit request/response mapping.
- `applyVariablePatches` writes `{{setvar}}` and `{{setglobalvar}}` output patches into runtime state immutably.
- Runtime validators and critics run after output parsing and record review trace entries.
- `src/run-cli.ts` runs one deterministic turn with a mock response or a real OpenAI-compatible endpoint.

Verification:

- `npm run typecheck`: passed.
- `npm test`: paste the exact Vitest file/test counts from the final run.
- `npm run build`: passed.
- Audit compare: ST final POST messages and runtime provider request messages match 25/25 by role+content for the Seraphina audit case.

Deviation from plan:

- Record each concrete implementation deviation discovered during execution, or write `None observed` after verification.
```

- [ ] **Step 3: Write Serena memory**

Use memory name `implementation/preset2agent-phase5-runtime-loop` and include:

```md
# Phase 5 runtime loop — 2026-05-19

Implemented files, public APIs, test counts, audit compare result, and any deviations from the plan.
```

- [ ] **Step 4: Request code review**

Dispatch reviewer with:

```text
Review Phase 5 runtime loop implementation. Focus on provider request mapping, state writeback, trace completeness, runtime CLI safety, tests, and ST audit parity. Verification passed: typecheck, npm test, build, audit compare native/runtime 25/25.
```

- [ ] **Step 5: Address reviewer feedback and finish change**

For Critical or Important findings, add failing tests first, implement the fix, then rerun:

```bash
npm run typecheck
npm test
npm run build
npx tsx .audit/st/generate-preset2agent-audit.ts
python3 .audit/st/compare-st-preset2agent.py
```

Commit:

```bash
jj describe -m "feat: add phase 5 runtime loop"
jj new
```

---

## Self-review

- Spec coverage: covers writer/provider adapter, runtime orchestration, output parser integration, state writeback, validation/critic hooks, CLI execution, trace and audit parity.
- Source preservation: compiler/parser/render raw structures remain intact; runtime consumes `PromptPlan.messages` as provider payload.
- Testability: each task starts with a failing Vitest test and has exact verification commands.
- Payload parity: Phase 5 runtime sends `providerRequest.messages` derived from the fixed `PromptPlan.messages`, preserving the 25/25 ST audit equality target.
