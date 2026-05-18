# Preset2Agent Phase 3 In-Chat + Regex Metadata Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add SillyTavern-style in-chat depth insertion and regex script metadata trace support.

**Architecture:** Phase 3 adds two focused capabilities. `in-chat.ts` provides deterministic insertion of in-chat prompt messages into chat history by depth, role, and order. `regex.ts` summarizes parsed `regex_scripts` hooks into traceable metadata without executing regex replacements. `render.ts` integrates both while preserving Phase 1/2 PromptPlan behavior when no chat history is provided.

**Tech Stack:** Node.js 20+, TypeScript, Vitest, tsx, npm scripts, Jujutsu (`jj`) for commits.

---

## Scope

This plan implements Phase 3 from `docs/superpowers/specs/2026-05-18-preset2agent-design.md`.

Deliverables:

- In-chat insertion helper and tests.
- `RenderPromptPlanInput.historyMessages` support.
- In-chat insertion trace in `GenerationTrace` and `TraceArtifact`.
- Regex script metadata summarizer and tests.
- Regex metadata in `GenerationTrace` and `TraceArtifact`.
- 双人成行 fixture test showing the active `📙文风` system prompt injected at depth 2.
- Public exports and design spec Implementation Results update.

Out-of-scope for this plan:

- Regex script execution or content rewriting.
- World Info scanner.
- Full Prompt Manager relative slot emulation.
- Provider-specific tokenization.
- Agent writer/critic loop.

---

## File Structure

Create or modify these files:

```txt
src/types.ts
src/in-chat.ts
src/regex.ts
src/render.ts
src/trace.ts
src/index.ts
tests/in-chat.test.ts
tests/regex.test.ts
tests/render.test.ts
tests/trace.test.ts
docs/superpowers/specs/2026-05-18-preset2agent-design.md
```

Responsibilities:

| File | Responsibility |
|---|---|
| `src/types.ts` | Add chat history, in-chat insertion, and regex summary trace types |
| `src/in-chat.ts` | Pure insertion algorithm by depth, role, and order |
| `src/regex.ts` | Convert RegexScriptHook metadata into stable trace summaries |
| `src/render.ts` | Integrate `historyMessages`, in-chat insertion, and regex trace summaries |
| `src/trace.ts` | Include in-chat and regex metadata in TraceArtifact |
| `src/index.ts` | Export `in-chat` and `regex` modules |
| `tests/in-chat.test.ts` | Unit tests for insertion index and sort semantics |
| `tests/regex.test.ts` | Unit tests for regex script metadata summaries |
| `tests/render.test.ts` | Integration tests with 双人成行 active in-chat prompt |
| `tests/trace.test.ts` | Trace artifact tests for new summary fields |

---

## Task 1: Add In-Chat Insertion Helper

**Files:**
- Modify: `src/types.ts`
- Create: `src/in-chat.ts`
- Test: `tests/in-chat.test.ts`

- [ ] **Step 1: Add in-chat types to `src/types.ts`**

Append these types near `PromptMessage` / `GenerationTrace`:

```ts
export type InChatPromptMessage = {
  message: PromptMessage;
  depth: number;
  order: number;
  role: NormalizedRole;
};

export type InChatInsertionTrace = {
  sourceNodeIds: PromptId[];
  depth: number;
  order: number;
  role: NormalizedRole;
  insertIndex: number;
  contentLength: number;
};

export type InChatInsertionResult = {
  messages: PromptMessage[];
  trace: InChatInsertionTrace[];
};
```

Extend `GenerationTrace` with:

```ts
  inChatInsertions: InChatInsertionTrace[];
```

- [ ] **Step 2: Write failing in-chat tests**

Create `tests/in-chat.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  createInChatPrompt,
  insertInChatMessages,
  roleSortRank,
} from '../src/in-chat.js';
import type { PromptMessage } from '../src/types.js';

function msg(role: PromptMessage['role'], content: string): PromptMessage {
  return { role, content, sourceNodeIds: [], slot: 'relative' };
}

describe('roleSortRank', () => {
  it('sorts user, assistant, then system', () => {
    expect(['system', 'assistant', 'user'].sort((a, b) => roleSortRank(a as PromptMessage['role']) - roleSortRank(b as PromptMessage['role']))).toEqual([
      'user',
      'assistant',
      'system',
    ]);
  });
});

describe('insertInChatMessages', () => {
  it('inserts depth 0 after latest message', () => {
    const history = [msg('user', 'old'), msg('assistant', 'latest')];
    const insertion = createInChatPrompt(msg('system', 'after latest'), { depth: 0, order: 100 });

    const result = insertInChatMessages(history, [insertion]);

    expect(result.messages.map((item) => item.content)).toEqual(['old', 'latest', 'after latest']);
    expect(result.trace[0]).toMatchObject({ depth: 0, insertIndex: 2 });
  });

  it('inserts depth 1 before latest message', () => {
    const history = [msg('user', 'old'), msg('assistant', 'latest')];
    const insertion = createInChatPrompt(msg('system', 'before latest'), { depth: 1, order: 100 });

    const result = insertInChatMessages(history, [insertion]);

    expect(result.messages.map((item) => item.content)).toEqual(['old', 'before latest', 'latest']);
    expect(result.trace[0]).toMatchObject({ depth: 1, insertIndex: 1 });
  });

  it('inserts depth 2 before the second-latest message', () => {
    const history = [msg('user', 'm1'), msg('assistant', 'm2'), msg('user', 'm3')];
    const insertion = createInChatPrompt(msg('system', 'before m2'), { depth: 2, order: 100 });

    const result = insertInChatMessages(history, [insertion]);

    expect(result.messages.map((item) => item.content)).toEqual(['m1', 'before m2', 'm2', 'm3']);
    expect(result.trace[0]).toMatchObject({ depth: 2, insertIndex: 1 });
  });

  it('sorts same-depth insertions by role rank then order', () => {
    const history = [msg('user', 'latest')];
    const insertions = [
      createInChatPrompt(msg('system', 'system 10'), { depth: 0, order: 10 }),
      createInChatPrompt(msg('user', 'user 20'), { depth: 0, order: 20 }),
      createInChatPrompt(msg('assistant', 'assistant 5'), { depth: 0, order: 5 }),
      createInChatPrompt(msg('user', 'user 1'), { depth: 0, order: 1 }),
    ];

    const result = insertInChatMessages(history, insertions);

    expect(result.messages.map((item) => item.content)).toEqual([
      'latest',
      'user 1',
      'user 20',
      'assistant 5',
      'system 10',
    ]);
  });
});
```

- [ ] **Step 3: Implement `src/in-chat.ts`**

Create `src/in-chat.ts`:

```ts
import type {
  InChatInsertionResult,
  InChatInsertionTrace,
  InChatPromptMessage,
  NormalizedRole,
  PromptMessage,
} from './types.js';

export type CreateInChatPromptOptions = {
  depth: number;
  order: number;
};

export function createInChatPrompt(
  message: PromptMessage,
  options: CreateInChatPromptOptions,
): InChatPromptMessage {
  return {
    message: { ...message, slot: 'in-chat' },
    depth: options.depth,
    order: options.order,
    role: message.role,
  };
}

export function roleSortRank(role: NormalizedRole): number {
  if (role === 'user') return 0;
  if (role === 'assistant') return 1;
  return 2;
}

export function insertionIndexForDepth(historyLength: number, depth: number): number {
  if (depth <= 0) return historyLength;
  return Math.max(0, historyLength - depth);
}

export function insertInChatMessages(
  historyMessages: PromptMessage[],
  insertions: InChatPromptMessage[],
): InChatInsertionResult {
  const grouped = new Map<number, InChatPromptMessage[]>();
  for (const insertion of insertions) {
    const insertIndex = insertionIndexForDepth(historyMessages.length, insertion.depth);
    const bucket = grouped.get(insertIndex) ?? [];
    bucket.push(insertion);
    grouped.set(insertIndex, bucket);
  }

  const output: PromptMessage[] = [];
  const trace: InChatInsertionTrace[] = [];

  for (let index = 0; index <= historyMessages.length; index += 1) {
    const bucket = grouped.get(index) ?? [];
    const sortedBucket = [...bucket].sort((left, right) => {
      const roleDiff = roleSortRank(left.role) - roleSortRank(right.role);
      if (roleDiff !== 0) return roleDiff;
      return left.order - right.order;
    });

    for (const insertion of sortedBucket) {
      output.push(insertion.message);
      trace.push({
        sourceNodeIds: [...insertion.message.sourceNodeIds],
        depth: insertion.depth,
        order: insertion.order,
        role: insertion.role,
        insertIndex: index,
        contentLength: insertion.message.content.length,
      });
    }

    if (index < historyMessages.length) {
      output.push(historyMessages[index]!);
    }
  }

  return { messages: output, trace };
}
```

- [ ] **Step 4: Run tests**

```bash
npm test -- tests/in-chat.test.ts
npm run typecheck
```

Expected:

```txt
PASS tests/in-chat.test.ts
```

- [ ] **Step 5: Commit**

```bash
jj status
jj commit -m "feat: add in-chat insertion helper"
```

---

## Task 2: Integrate In-Chat Insertion into Renderer

**Files:**
- Modify: `src/render.ts`
- Modify: `src/types.ts`
- Test: `tests/render.test.ts`

- [ ] **Step 1: Extend `RenderPromptPlanInput` in `src/render.ts`**

Add optional history messages:

```ts
  historyMessages?: PromptMessage[];
```

- [ ] **Step 2: Write render integration tests**

Add this block to `tests/render.test.ts`:

```ts
describe('renderPromptPlan in-chat history insertion', () => {
  it('inserts 双人成行 active in-chat prompt at depth 2 when history is provided', () => {
    const bundle = parsePreset(readSamplePreset('duoren'), {
      sourcePath: sampleFiles.duoren,
    });
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
      characterId: 100001,
    });
    const historyMessages = [
      { role: 'user', content: 'history 1', sourceNodeIds: [], slot: 'relative' },
      { role: 'assistant', content: 'history 2', sourceNodeIds: [], slot: 'relative' },
      { role: 'user', content: 'history 3', sourceNodeIds: [], slot: 'relative' },
    ] as const;

    const plan = renderPromptPlan({
      bundle,
      profile,
      runtimeState: createDefaultRuntimeState(),
      dynamicSlots: {},
      historyMessages: [...historyMessages],
      generationType: 'normal',
    });

    const inChatMessages = plan.messages.filter((message) => message.slot === 'in-chat');
    expect(inChatMessages).toHaveLength(1);
    expect(inChatMessages[0]!.role).toBe('system');
    expect(inChatMessages[0]!.content).toContain('<style>');
    expect(plan.trace.inChatInsertions).toHaveLength(1);
    expect(plan.trace.inChatInsertions[0]).toMatchObject({
      depth: 2,
      order: 100,
      role: 'system',
      insertIndex: 1,
    });

    const historyIndex = plan.messages.findIndex((message) => message.content === 'history 2');
    const insertionIndex = plan.messages.findIndex((message) => message.slot === 'in-chat');
    expect(insertionIndex).toBeLessThan(historyIndex);
  });

  it('preserves current flat behavior when historyMessages is omitted', () => {
    const bundle = parsePreset(readSamplePreset('duoren'), {
      sourcePath: sampleFiles.duoren,
    });
    const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
      characterId: 100001,
    });

    const plan = renderPromptPlan({
      bundle,
      profile,
      runtimeState: createDefaultRuntimeState(),
      dynamicSlots: {},
      generationType: 'normal',
    });

    expect(plan.messages.filter((message) => message.slot === 'in-chat')).toHaveLength(1);
    expect(plan.trace.inChatInsertions).toHaveLength(0);
  });
});
```

- [ ] **Step 3: Update `src/render.ts`**

Import:

```ts
import { createInChatPrompt, insertInChatMessages } from './in-chat.js';
```

Modify the message construction section:

```ts
  const allMessages = renderedNodes.map(toPromptMessage);
  const nonEmptyMessages = allMessages.filter((m) => m.content.length > 0);
  const relativeMessages = nonEmptyMessages.filter((message) => message.slot === 'relative');
  const inChatMessages = nonEmptyMessages.filter((message) => message.slot === 'in-chat');

  const inChatPrompts = renderedNodes
    .map((node) => ({ node, message: toPromptMessage(node) }))
    .filter((item) => item.message.content.length > 0 && item.message.slot === 'in-chat')
    .map((item) => {
      const injection = item.node.activeNode.node.injection;
      return createInChatPrompt(item.message, {
        depth: injection.depth,
        order: injection.order,
      });
    });

  const historyMessages = input.historyMessages ?? [];
  const inChatResult = historyMessages.length > 0
    ? insertInChatMessages(historyMessages, inChatPrompts)
    : { messages: inChatMessages, trace: [] };
  const messages = [...relativeMessages, ...inChatResult.messages];
```

Update trace:

```ts
    inChatInsertions: inChatResult.trace,
```

- [ ] **Step 4: Run render tests**

```bash
npm test -- tests/render.test.ts
npm run typecheck
```

- [ ] **Step 5: Commit**

```bash
jj status
jj commit -m "feat: integrate in-chat history insertion"
```

---

## Task 3: Add Regex Metadata Trace

**Files:**
- Modify: `src/types.ts`
- Create: `src/regex.ts`
- Modify: `src/render.ts`
- Modify: `src/trace.ts`
- Test: `tests/regex.test.ts`
- Test: `tests/trace.test.ts`

- [ ] **Step 1: Add regex trace type to `src/types.ts`**

Add:

```ts
export type RegexScriptTrace = {
  id: string;
  name: string;
  enabled: boolean;
  placement: number[];
  promptOnly: boolean;
  markdownOnly: boolean;
  findRegexLength: number;
  replaceStringLength: number;
};
```

Extend `GenerationTrace` with:

```ts
  regexScripts: RegexScriptTrace[];
```

Extend `TraceSummary` with:

```ts
  regexScriptCount: number;
  enabledRegexScriptCount: number;
```

Extend `TraceArtifact` with:

```ts
  regexScripts: RegexScriptTrace[];
```

- [ ] **Step 2: Create regex summary tests**

Create `tests/regex.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { parsePreset } from '../src/parser.js';
import { summarizeRegexScripts } from '../src/regex.js';
import { readSamplePreset, sampleFiles } from './fixtures.js';

function regexSummaryFor(key: keyof typeof sampleFiles) {
  const bundle = parsePreset(readSamplePreset(key), { sourcePath: sampleFiles[key] });
  return summarizeRegexScripts(bundle.runtimeHooks);
}

describe('summarizeRegexScripts', () => {
  it('counts regex scripts from all sample presets', () => {
    expect(regexSummaryFor('xiajin')).toHaveLength(9);
    expect(regexSummaryFor('hana')).toHaveLength(14);
    expect(regexSummaryFor('duoren')).toHaveLength(24);
  });

  it('exports stable metadata without raw regex bodies', () => {
    const summary = regexSummaryFor('xiajin');
    expect(summary[0]).toMatchObject({
      name: '【云瑾】包裹最新指示',
      enabled: true,
      placement: [1],
      promptOnly: true,
      markdownOnly: false,
    });
    expect(summary[0]!.findRegexLength).toBeGreaterThan(0);
    expect(summary[0]!.replaceStringLength).toBeGreaterThan(0);
    expect(summary[0]).not.toHaveProperty('raw');
  });
});
```

- [ ] **Step 3: Implement `src/regex.ts`**

Create `src/regex.ts`:

```ts
import type { RegexScriptTrace, RuntimeHook } from './types.js';

export function summarizeRegexScripts(hooks: RuntimeHook[]): RegexScriptTrace[] {
  return hooks
    .filter((hook) => hook.kind === 'regex-script')
    .map((hook) => ({
      id: hook.id,
      name: hook.name,
      enabled: hook.enabled,
      placement: [...hook.placement],
      promptOnly: hook.promptOnly,
      markdownOnly: hook.markdownOnly,
      findRegexLength: hook.raw.findRegex?.length ?? 0,
      replaceStringLength: hook.raw.replaceString?.length ?? 0,
    }));
}
```

- [ ] **Step 4: Integrate regex summary into render and trace**

In `src/render.ts`, import `summarizeRegexScripts` and include in trace:

```ts
regexScripts: summarizeRegexScripts(bundle.runtimeHooks),
```

In `src/trace.ts`, update summary and artifact:

```ts
regexScriptCount: plan.trace.regexScripts.length,
enabledRegexScriptCount: plan.trace.regexScripts.filter((script) => script.enabled).length,
```

and:

```ts
regexScripts: plan.trace.regexScripts,
```

- [ ] **Step 5: Update trace tests**

Add expectations to `tests/trace.test.ts`:

```ts
expect(artifact.summary.regexScriptCount).toBe(9);
expect(artifact.summary.enabledRegexScriptCount).toBe(8);
expect(artifact.regexScripts).toHaveLength(9);
expect(artifact.regexScripts[0]!.name).toBe('【云瑾】包裹最新指示');
```

- [ ] **Step 6: Run tests**

```bash
npm test -- tests/regex.test.ts tests/trace.test.ts tests/render.test.ts
npm run typecheck
```

- [ ] **Step 7: Commit**

```bash
jj status
jj commit -m "feat: trace regex script metadata"
```

---

## Task 4: Update Public Exports and Documentation Results

**Files:**
- Modify: `src/index.ts`
- Modify: `docs/superpowers/specs/2026-05-18-preset2agent-design.md`

- [ ] **Step 1: Update `src/index.ts`**

Replace with:

```ts
export * from './types.js';
export * from './parser.js';
export * from './profile.js';
export * from './macro.js';
export * from './render.js';
export * from './budget.js';
export * from './trace.js';
export * from './output-parser.js';
export * from './in-chat.js';
export * from './regex.js';
```

- [ ] **Step 2: Run full verification**

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/phase3-plan.json --trace-out .preset2agent/phase3-trace.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```

- [ ] **Step 3: Verify shape**

```bash
node - <<'NODE'
const trace = require('./.preset2agent/phase3-trace.json');
if (trace.summary.activeNodeCount !== 32) throw new Error('active count mismatch');
if (trace.summary.regexScriptCount !== 9) throw new Error('regex count mismatch');
if (trace.regexScripts.length !== 9) throw new Error('regex list mismatch');
console.log(JSON.stringify({
  activeNodeCount: trace.summary.activeNodeCount,
  regexScriptCount: trace.summary.regexScriptCount,
  enabledRegexScriptCount: trace.summary.enabledRegexScriptCount,
  macroEventCount: trace.summary.macroEventCount,
}, null, 2));
NODE
```

- [ ] **Step 4: Append Phase 3 results to design spec**

Append under `## Implementation Results`:

```md
### Phase 3 In-Chat + Regex Metadata

Implemented files:

- `src/in-chat.ts`
- `src/regex.ts`
- `tests/in-chat.test.ts`
- `tests/regex.test.ts`

Verification commands:

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/phase3-plan.json --trace-out .preset2agent/phase3-trace.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```

Results:

- In-chat helper inserts depth 0 after latest, depth 1 before latest, depth 2 before second-latest.
- In-chat helper sorts same-depth prompts by role order user → assistant → system, then injection order.
- Renderer supports optional `historyMessages` and records `inChatInsertions` trace events.
- 双人成行 profile 100001 injects active `📙文风` at depth 2 when history is provided.
- Regex metadata trace records counts and stable metadata for parsed `regex_scripts`.
```

- [ ] **Step 5: Marker scan**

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

- [ ] **Step 6: Commit**

```bash
jj status
jj commit -m "docs: record phase 3 in-chat regex results"
```

---

## Self-Review Checklist

Spec coverage:

- In-chat prompt insertion by depth: Task 1.
- Role/order sorting for same depth: Task 1.
- Renderer integration with optional chat history: Task 2.
- 双人成行 in-chat fixture support: Task 2.
- Regex metadata parser/trace: Task 3.
- Public exports and docs results: Task 4.

Type consistency:

- `InChatPromptMessage.message` uses `PromptMessage`.
- `InChatInsertionTrace.role` uses `NormalizedRole`.
- `GenerationTrace.inChatInsertions` uses `InChatInsertionTrace[]`.
- `GenerationTrace.regexScripts` uses `RegexScriptTrace[]`.
- `TraceArtifact.regexScripts` mirrors `plan.trace.regexScripts`.

Verification commands for the full plan:

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/phase3-plan.json --trace-out .preset2agent/phase3-trace.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```
