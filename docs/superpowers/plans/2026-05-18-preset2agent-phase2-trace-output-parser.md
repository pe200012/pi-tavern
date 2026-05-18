# Preset2Agent Phase 2 Trace + OutputParser Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add stable trace artifact export and basic output parsing for StatusBlock, action options, and variable patch macros.

**Architecture:** Phase 2 keeps the Phase 1 compiler unchanged and adds two focused modules: `trace.ts` derives a stable, compact artifact from `PromptPlan`; `output-parser.ts` parses model output into structured post-processing data. CLI gains an optional `--trace-out` flag that writes the trace artifact beside the full PromptPlan.

**Tech Stack:** Node.js 20+, TypeScript, Vitest, tsx, npm scripts, Jujutsu (`jj`) for commits.

---

## Scope

This plan implements Phase 2 from `docs/superpowers/specs/2026-05-18-preset2agent-design.md`.

Deliverables:

- `TraceArtifact` and trace summary types.
- `createTraceArtifact(plan)` and `serializeTraceArtifact(artifact)`.
- Snapshot-style active node order tests for 夏瑾.
- Macro timeline summary tests.
- `parseOutput(text)` for StatusBlock, action options, and variable patch macros.
- CLI `--trace-out` option.
- Documentation update in the design spec.

Out-of-scope for this plan:

- Writer model calls.
- World Info scanner.
- Regex script execution.
- Agent loop state writeback.
- Full schema validation for arbitrary custom status formats.

---

## File Structure

Create or modify these files:

```txt
src/types.ts
src/trace.ts
src/output-parser.ts
src/cli.ts
src/index.ts
tests/trace.test.ts
tests/output-parser.test.ts
tests/cli.test.ts
docs/superpowers/specs/2026-05-18-preset2agent-design.md
```

Responsibilities:

| File | Responsibility |
|---|---|
| `src/types.ts` | Add `TraceArtifact`, `TraceSummary`, `TraceNodeSummary`, `OutputParseResult`, `StatusBlockParse`, `ActionOption`, `VariablePatch` |
| `src/trace.ts` | Build stable trace artifact from `PromptPlan` |
| `src/output-parser.ts` | Parse model output text into structured blocks/options/patches |
| `src/cli.ts` | Add optional `--trace-out` export |
| `src/index.ts` | Export trace and output parser modules |
| `tests/trace.test.ts` | Verify trace artifact shape, active node order, macro timeline summary |
| `tests/output-parser.test.ts` | Verify StatusBlock/action option/variable patch parsing |
| `tests/cli.test.ts` | Verify CLI trace artifact export |

---

## Task 1: Add TraceArtifact Types and Trace Exporter

**Files:**
- Modify: `src/types.ts`
- Create: `src/trace.ts`
- Test: `tests/trace.test.ts`

- [ ] **Step 1: Add trace types to `src/types.ts`**

Append these type definitions after `PromptPlan`:

```ts
export type TraceSummary = {
  activeNodeCount: number;
  messageCount: number;
  macroEventCount: number;
  setvarCount: number;
  getvarCount: number;
  inChatMessageCount: number;
  hookCount: number;
  registryDiagnosticCount: number;
  usedTokens: number;
};

export type TraceNodeSummary = {
  index: number;
  id: PromptId;
  name: string;
  role: PromptRole;
  enabledBy: ActivePromptNode['enabledBy'];
  slot: 'relative' | 'in-chat';
  diagnostics: string[];
};

export type TraceArtifact = {
  version: 1;
  meta: PromptPlan['meta'];
  summary: TraceSummary;
  activeNodeOrder: TraceNodeSummary[];
  macroTimeline: MacroTrace[];
  hookSummary: GenerationTrace['hookSummary'];
  registryDiagnostics: RegistryDiagnostic[];
  budget: BudgetReport;
};
```

- [ ] **Step 2: Write failing trace tests**

Create `tests/trace.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDefaultRuntimeState } from '../src/macro.js';
import { parsePreset } from '../src/parser.js';
import { selectPromptOrderProfile } from '../src/profile.js';
import { renderPromptPlan } from '../src/render.js';
import {
  createTraceArtifact,
  serializeTraceArtifact,
  summarizeTrace,
} from '../src/trace.js';
import { readSamplePreset, sampleFiles } from './fixtures.js';

function renderXiajinPlan() {
  const bundle = parsePreset(readSamplePreset('xiajin'), {
    sourcePath: sampleFiles.xiajin,
  });
  const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
    characterId: 100001,
  });
  return renderPromptPlan({
    bundle,
    profile,
    runtimeState: createDefaultRuntimeState({
      latestUserMessage: '请扩写这一幕。',
      charName: 'Haruki',
      userName: 'User',
    }),
    dynamicSlots: {},
    generationType: 'normal',
  });
}

describe('createTraceArtifact', () => {
  it('exports a stable trace artifact for 夏瑾', () => {
    const plan = renderXiajinPlan();
    const artifact = createTraceArtifact(plan);

    expect(artifact.version).toBe(1);
    expect(artifact.meta.profileId).toBe(100001);
    expect(artifact.summary.activeNodeCount).toBe(32);
    expect(artifact.summary.messageCount).toBe(21);
    expect(artifact.summary.macroEventCount).toBe(plan.trace.macroTrace.length);
    expect(artifact.summary.setvarCount).toBeGreaterThan(0);
    expect(artifact.summary.getvarCount).toBeGreaterThan(0);
    expect(artifact.activeNodeOrder).toHaveLength(32);
    expect(artifact.activeNodeOrder.slice(0, 5).map((node) => node.name)).toEqual([
      '🛡️ 变量（别动）',
      '📘 字数设置（随意更改）',
      '🛡️最大推理强度',
      '📙长思考',
      '🛡️系统提示',
    ]);
  });

  it('captures the tail of the active node order', () => {
    const artifact = createTraceArtifact(renderXiajinPlan());

    expect(artifact.activeNodeOrder.slice(-5).map((node) => node.name)).toEqual([
      '🧊抗机器人',
      '⚙️人称',
      '🛡️准则结束',
      '📘格式姬（无格式卡不用开）',
      '📘更强的穿甲',
    ]);
  });

  it('serializes with a trailing newline', () => {
    const artifact = createTraceArtifact(renderXiajinPlan());
    const serialized = serializeTraceArtifact(artifact);

    expect(serialized.endsWith('\n')).toBe(true);
    expect(JSON.parse(serialized)).toMatchObject({
      version: 1,
      meta: { profileId: 100001 },
    });
  });
});

describe('summarizeTrace', () => {
  it('summarizes macro and in-chat counts', () => {
    const plan = renderXiajinPlan();
    const summary = summarizeTrace(plan);

    expect(summary.activeNodeCount).toBe(32);
    expect(summary.inChatMessageCount).toBe(0);
    expect(summary.setvarCount).toBe(
      plan.trace.macroTrace.filter((event) => event.operation === 'setvar').length,
    );
    expect(summary.getvarCount).toBe(
      plan.trace.macroTrace.filter((event) => event.operation === 'getvar').length,
    );
  });
});
```

- [ ] **Step 3: Run trace tests to verify failure**

Run:

```bash
npm test -- tests/trace.test.ts
```

Expected:

```txt
FAIL tests/trace.test.ts
Error: Cannot find module '../src/trace.js'
```

- [ ] **Step 4: Implement `src/trace.ts`**

Create `src/trace.ts`:

```ts
import type {
  PromptPlan,
  TraceArtifact,
  TraceNodeSummary,
  TraceSummary,
} from './types.js';

export function summarizeTrace(plan: PromptPlan): TraceSummary {
  const macroTimeline = plan.trace.macroTrace;
  return {
    activeNodeCount: plan.activeNodes.length,
    messageCount: plan.messages.length,
    macroEventCount: macroTimeline.length,
    setvarCount: macroTimeline.filter((event) => event.operation === 'setvar').length,
    getvarCount: macroTimeline.filter((event) => event.operation === 'getvar').length,
    inChatMessageCount: plan.messages.filter((message) => message.slot === 'in-chat').length,
    hookCount: plan.trace.hookSummary.length,
    registryDiagnosticCount: plan.trace.registryDiagnostics.length,
    usedTokens: plan.budget.usedTokens,
  };
}

export function createTraceArtifact(plan: PromptPlan): TraceArtifact {
  return {
    version: 1,
    meta: plan.meta,
    summary: summarizeTrace(plan),
    activeNodeOrder: plan.activeNodes.map(toTraceNodeSummary),
    macroTimeline: plan.trace.macroTrace,
    hookSummary: plan.trace.hookSummary,
    registryDiagnostics: plan.trace.registryDiagnostics,
    budget: plan.budget,
  };
}

export function serializeTraceArtifact(artifact: TraceArtifact): string {
  return `${JSON.stringify(artifact, null, 2)}\n`;
}

function toTraceNodeSummary(activeNode: PromptPlan['activeNodes'][number], index: number): TraceNodeSummary {
  return {
    index,
    id: activeNode.node.id,
    name: activeNode.node.name,
    role: activeNode.node.role,
    enabledBy: activeNode.enabledBy,
    slot: activeNode.node.injection.mode,
    diagnostics: [...activeNode.diagnostics],
  };
}
```

- [ ] **Step 5: Run trace tests**

Run:

```bash
npm test -- tests/trace.test.ts
npm run typecheck
```

Expected:

```txt
PASS tests/trace.test.ts
```

- [ ] **Step 6: Commit trace exporter**

```bash
jj status
jj commit -m "feat: export stable generation trace artifacts"
```

---

## Task 2: Implement OutputParser

**Files:**
- Modify: `src/types.ts`
- Create: `src/output-parser.ts`
- Test: `tests/output-parser.test.ts`

- [ ] **Step 1: Add output parser types to `src/types.ts`**

Append these types after the trace artifact types:

```ts
export type StatusBlockParse = {
  tag: string;
  raw: string;
  content: string;
  start: number;
  end: number;
};

export type ActionOption = {
  raw: string;
  label: string;
  index?: number;
};

export type VariablePatch = {
  raw: string;
  scope: 'local' | 'global';
  key: string;
  value: string;
};

export type OutputParseResult = {
  text: string;
  statusBlocks: StatusBlockParse[];
  actionOptions: ActionOption[];
  variablePatches: VariablePatch[];
};
```

- [ ] **Step 2: Write failing output parser tests**

Create `tests/output-parser.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  extractActionOptions,
  extractStatusBlocks,
  extractVariablePatches,
  parseOutput,
} from '../src/output-parser.js';

describe('extractStatusBlocks', () => {
  it('extracts XML-style StatusBlock sections', () => {
    const text = '正文\n<StatusBlock>\n地点：花园\n时间：黄昏\n</StatusBlock>';
    const blocks = extractStatusBlocks(text);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      tag: 'StatusBlock',
      content: '地点：花园\n时间：黄昏',
    });
    expect(blocks[0]!.raw).toContain('<StatusBlock>');
  });

  it('extracts lowercase status tags', () => {
    const blocks = extractStatusBlocks('<status>HP: 10</status>');

    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.tag).toBe('status');
    expect(blocks[0]!.content).toBe('HP: 10');
  });
});

describe('extractActionOptions', () => {
  it('extracts numbered action options after an action heading', () => {
    const text = '行动选项：\n1. 继续前进\n2. 停下来观察\n正文不在选项里';
    const options = extractActionOptions(text);

    expect(options).toEqual([
      { raw: '1. 继续前进', index: 1, label: '继续前进' },
      { raw: '2. 停下来观察', index: 2, label: '停下来观察' },
    ]);
  });

  it('extracts bullet action options after a choices heading', () => {
    const text = 'Choices:\n- Ask Hana\n- Leave quietly';
    const options = extractActionOptions(text);

    expect(options).toEqual([
      { raw: '- Ask Hana', label: 'Ask Hana' },
      { raw: '- Leave quietly', label: 'Leave quietly' },
    ]);
  });
});

describe('extractVariablePatches', () => {
  it('extracts local setvar patches', () => {
    const patches = extractVariablePatches('正文 {{setvar::mood::calm}}');

    expect(patches).toEqual([
      { raw: '{{setvar::mood::calm}}', scope: 'local', key: 'mood', value: 'calm' },
    ]);
  });

  it('extracts global setglobalvar patches and preserves :: in values', () => {
    const patches = extractVariablePatches('{{setglobalvar::route::A::B}}');

    expect(patches).toEqual([
      { raw: '{{setglobalvar::route::A::B}}', scope: 'global', key: 'route', value: 'A::B' },
    ]);
  });
});

describe('parseOutput', () => {
  it('combines status blocks, action options, and variable patches', () => {
    const result = parseOutput([
      '正文',
      '<StatusBlock>地点：花园</StatusBlock>',
      '行动选项：',
      '1. 继续前进',
      '{{setvar::mood::calm}}',
    ].join('\n'));

    expect(result.statusBlocks).toHaveLength(1);
    expect(result.actionOptions).toHaveLength(1);
    expect(result.variablePatches).toHaveLength(1);
    expect(result.text).toContain('正文');
  });
});
```

- [ ] **Step 3: Run output parser tests to verify failure**

Run:

```bash
npm test -- tests/output-parser.test.ts
```

Expected:

```txt
FAIL tests/output-parser.test.ts
Error: Cannot find module '../src/output-parser.js'
```

- [ ] **Step 4: Implement `src/output-parser.ts`**

Create `src/output-parser.ts`:

```ts
import type {
  ActionOption,
  OutputParseResult,
  StatusBlockParse,
  VariablePatch,
} from './types.js';

const STATUS_BLOCK_RE = /<(?<tag>StatusBlock|status)>\s*(?<content>[\s\S]*?)\s*<\/\k<tag>>/giu;
const VARIABLE_PATCH_RE = /\{\{(?<kind>setvar|setglobalvar)::(?<key>[^:}]+)::(?<value>[\s\S]*?)\}\}/gu;
const ACTION_HEADING_RE = /^(?:行动选项|可选行动|选择|Choices?)[:：]?\s*$/iu;
const NUMBERED_OPTION_RE = /^(?<index>\d+)[.)、]\s*(?<label>.+)$/u;
const BULLET_OPTION_RE = /^[-*]\s*(?<label>.+)$/u;

export function parseOutput(text: string): OutputParseResult {
  return {
    text,
    statusBlocks: extractStatusBlocks(text),
    actionOptions: extractActionOptions(text),
    variablePatches: extractVariablePatches(text),
  };
}

export function extractStatusBlocks(text: string): StatusBlockParse[] {
  return [...text.matchAll(STATUS_BLOCK_RE)].map((match) => {
    const raw = match[0];
    const tag = match.groups?.tag ?? 'StatusBlock';
    const content = (match.groups?.content ?? '').trim();
    const start = match.index ?? 0;
    return {
      tag,
      raw,
      content,
      start,
      end: start + raw.length,
    };
  });
}

export function extractVariablePatches(text: string): VariablePatch[] {
  return [...text.matchAll(VARIABLE_PATCH_RE)].map((match) => {
    const kind = match.groups?.kind ?? 'setvar';
    return {
      raw: match[0],
      scope: kind === 'setglobalvar' ? 'global' : 'local',
      key: match.groups?.key ?? '',
      value: match.groups?.value ?? '',
    };
  });
}

export function extractActionOptions(text: string): ActionOption[] {
  const lines = text.split(/\r?\n/u);
  const options: ActionOption[] = [];
  let collecting = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      if (collecting) break;
      continue;
    }

    if (ACTION_HEADING_RE.test(trimmed)) {
      collecting = true;
      continue;
    }

    if (!collecting) continue;

    const numbered = NUMBERED_OPTION_RE.exec(trimmed);
    if (numbered?.groups) {
      options.push({
        raw: trimmed,
        index: Number(numbered.groups.index),
        label: numbered.groups.label.trim(),
      });
      continue;
    }

    const bullet = BULLET_OPTION_RE.exec(trimmed);
    if (bullet?.groups) {
      options.push({
        raw: trimmed,
        label: bullet.groups.label.trim(),
      });
      continue;
    }

    break;
  }

  return options;
}
```

- [ ] **Step 5: Run output parser tests**

Run:

```bash
npm test -- tests/output-parser.test.ts
npm run typecheck
```

Expected:

```txt
PASS tests/output-parser.test.ts
```

- [ ] **Step 6: Commit output parser**

```bash
jj status
jj commit -m "feat: parse generated output contracts"
```

---

## Task 3: Add CLI Trace Export

**Files:**
- Modify: `src/cli.ts`
- Modify: `tests/cli.test.ts`

- [ ] **Step 1: Update CLI test for trace artifact export**

Add this test to `tests/cli.test.ts`:

```ts
  it('exports a trace artifact when --trace-out is provided', () => {
    const tmpDir = mkdtempSync(resolve(tmpdir(), 'preset2agent-cli-trace-'));
    try {
      const outPath = resolve(tmpDir, 'plan.json');
      const tracePath = resolve(tmpDir, 'trace.json');

      execFileSync(
        'npx',
        [
          'tsx',
          'src/cli.ts',
          '--preset',
          '夏瑾 双鱼座 Beta 0.40.json',
          '--profile',
          '100001',
          '--out',
          outPath,
          '--trace-out',
          tracePath,
          '--latest-user-message',
          '请扩写这一幕。',
          '--char',
          'Haruki',
          '--user',
          'User',
        ],
        {
          cwd: process.cwd(),
          stdio: 'pipe',
        },
      );

      const trace = JSON.parse(readFileSync(tracePath, 'utf8')) as Record<string, unknown>;
      const summary = trace.summary as Record<string, unknown>;

      expect(trace.version).toBe(1);
      expect((trace.meta as Record<string, unknown>).profileId).toBe(100001);
      expect(summary.activeNodeCount).toBe(32);
      expect(summary.macroEventCount).toBeGreaterThan(0);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
```

- [ ] **Step 2: Run CLI tests to verify failure**

Run:

```bash
npm test -- tests/cli.test.ts
```

Expected:

```txt
FAIL tests/cli.test.ts
```

The failure should show missing or ignored `--trace-out` behavior.

- [ ] **Step 3: Update `src/cli.ts`**

Modify `src/cli.ts`:

```ts
import { createTraceArtifact, serializeTraceArtifact } from './trace.js';
```

Extend `CliArgs`:

```ts
traceOut?: string;
```

Extend `parseArgs` return object:

```ts
traceOut: raw['trace-out'],
```

After writing the PromptPlan JSON in `main`, add:

```ts
  if (args.traceOut !== undefined) {
    const traceOutPath = resolve(process.cwd(), args.traceOut);
    mkdirSync(dirname(traceOutPath), { recursive: true });
    writeFileSync(
      traceOutPath,
      serializeTraceArtifact(createTraceArtifact(plan)),
      'utf8',
    );
  }
```

- [ ] **Step 4: Run CLI tests**

Run:

```bash
npm test -- tests/cli.test.ts
npm run typecheck
```

Expected:

```txt
PASS tests/cli.test.ts
```

- [ ] **Step 5: Commit CLI trace export**

```bash
jj status
jj commit -m "feat: export trace artifacts from CLI"
```

---

## Task 4: Update Public Exports and Documentation Results

**Files:**
- Modify: `src/index.ts`
- Modify: `docs/superpowers/specs/2026-05-18-preset2agent-design.md`

- [ ] **Step 1: Update `src/index.ts`**

Replace `src/index.ts` with:

```ts
export * from './types.js';
export * from './parser.js';
export * from './profile.js';
export * from './macro.js';
export * from './render.js';
export * from './budget.js';
export * from './trace.js';
export * from './output-parser.js';
```

- [ ] **Step 2: Run full verification**

Run:

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/phase2-plan.json --trace-out .preset2agent/phase2-trace.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```

- [ ] **Step 3: Verify plan and trace shape**

Run:

```bash
node - <<'NODE'
const plan = require('./.preset2agent/phase2-plan.json');
const trace = require('./.preset2agent/phase2-trace.json');
if (plan.meta.profileId !== 100001) throw new Error('plan profile mismatch');
if (plan.activeNodes.length !== 32) throw new Error('plan active count mismatch');
if (trace.version !== 1) throw new Error('trace version mismatch');
if (trace.summary.activeNodeCount !== 32) throw new Error('trace active count mismatch');
if (trace.summary.macroEventCount < 11) throw new Error('trace macro count mismatch');
console.log(JSON.stringify({
  planProfileId: plan.meta.profileId,
  planActiveNodes: plan.activeNodes.length,
  traceVersion: trace.version,
  traceActiveNodes: trace.summary.activeNodeCount,
  traceMacroEvents: trace.summary.macroEventCount,
}, null, 2));
NODE
```

Expected output shape:

```json
{
  "planProfileId": 100001,
  "planActiveNodes": 32,
  "traceVersion": 1,
  "traceActiveNodes": 32,
  "traceMacroEvents": 34
}
```

- [ ] **Step 4: Append Phase 2 results to design spec**

Append this section under the existing `## Implementation Results` section:

```md
### Phase 2 Trace + OutputParser

Implemented files:

- `src/trace.ts`
- `src/output-parser.ts`
- `tests/trace.test.ts`
- `tests/output-parser.test.ts`

Verification commands:

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/phase2-plan.json --trace-out .preset2agent/phase2-trace.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```

Results:

- Trace artifact export records active node order, macro timeline, hook summary, registry diagnostics, and budget report.
- OutputParser extracts XML-style StatusBlock sections.
- OutputParser extracts action options after action headings.
- OutputParser extracts local/global variable patch macros.
- CLI writes both PromptPlan JSON and TraceArtifact JSON when `--trace-out` is provided.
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

Expected empty output.

- [ ] **Step 6: Commit Phase 2 completion**

```bash
jj status
jj commit -m "docs: record phase 2 trace parser results"
```

---

## Self-Review Checklist

Spec coverage:

- GenerationTrace exporter: Task 1.
- Active node order snapshot tests: Task 1.
- Macro timeline summary tests: Task 1.
- StatusBlock parser: Task 2.
- Action options parser: Task 2.
- Variable patch parser: Task 2.
- CLI trace export: Task 3.
- Public exports and docs results: Task 4.

Type consistency:

- `TraceArtifact.summary` uses `TraceSummary`.
- `TraceArtifact.activeNodeOrder` uses `TraceNodeSummary[]`.
- `parseOutput` returns `OutputParseResult`.
- `extractStatusBlocks`, `extractActionOptions`, and `extractVariablePatches` return the typed arrays listed in `OutputParseResult`.
- CLI `traceOut` is optional and writes only when present.

Verification commands for the full plan:

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/phase2-plan.json --trace-out .preset2agent/phase2-trace.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```
