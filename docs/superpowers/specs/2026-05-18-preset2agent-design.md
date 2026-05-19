# Preset2Agent 设计方案

日期：2026-05-18  
状态：待用户审阅

## Background

Preset2Agent 的目标是把 SillyTavern 补全预设转换成 agent 可执行的运行时策略包。它继承 tavern2agent 的思路：把酒馆中靠 prompt、宏、世界书、正则、脚本模拟出来的行为，迁移成 agent 侧的显式运行时逻辑。

本设计基于三个样本：

| 样本 | 条目数 | 当前有效条目数 | 主要特征 |
|---|---:|---:|---|
| 夏瑾 双鱼座 Beta 0.40 | 140 | 32 | 扩写/续写任务预设，变量少，全部 relative prompt |
| Hana 繁花 v3.2 | 152 | 77 | 花语文风模块、DeepSeek 分支、JS helper scripts |
| 双人成行 V6.1—向斜阳 | 233 | 76 | 大型开关矩阵、多模型分支、少量 in-chat prompt |

项目的核心产物是可回放的 `PromptPlan + Trace`。第一阶段先复现 SillyTavern Prompt Manager 的有效装配行为，再接入 writer agent、validator、critic、World Info provider 和脚本 loop。

## Problem

SillyTavern 的一次生成是事件驱动的 prompt compilation pipeline。一次生成会把用户输入、角色卡、AI preset、历史消息、世界书、扩展注入、变量宏、正则脚本、生成模式编译成最终请求。

社区常见组合会继续扩展这个流程：发送前脚本改写输入，世界书作为 router 激活模块，Prompt Manager 组装上下文，回复后脚本解析状态栏并写回变量，必要时触发 quiet generation 做总结或 tracker。

因此 Preset2Agent 的设计目标是复现这些阶段的行为语义。单纯导出一个大 prompt 会丢失开关、变量、副作用、世界书路由、预算裁剪和输出写回。

## Questions and Answers

### Q1. 什么是 preset JSON 的 source of truth？

`prompts[]` 是提示词 registry，`prompt_order[].order` 是实际布局和启用状态来源。解析器必须先读取 registry，再选择一个 `PromptOrderProfile` 解析有效条目。

```ts
type PromptRegistry = {
  all: PromptNode[];
  byIdentifier: Record<PromptId, PromptNode[]>;
  diagnostics: RegistryDiagnostic[];
};

type RegistryDiagnostic =
  | { kind: 'duplicate-identifier'; identifier: PromptId; sourceIndexes: number[] };

type PromptOrderProfile = {
  characterId: number;
  entries: Array<{
    identifier: PromptId;
    enabled: boolean;
  }>;
};
```

`PromptRegistry` stores arrays by identifier because one sample contains a duplicate identifier. Resolver records a diagnostic and selects the first matching node when `prompt_order` gives no extra disambiguator.

### Q2. `prompts[].enabled` 怎么处理？

`prompt_order` 中的 `enabled` 优先。`prompts[].enabled` 只作为 fallback。夏瑾和 Hana 的 registry 中大量条目显示 disabled，但当前 profile 中许多条目实际启用。

有效启用规则：

1. 使用 selected `PromptOrderProfile.entries[].enabled`。
2. profile 缺失时使用 `PromptNode.enabled`。
3. marker prompt 作为动态槽位保留，由运行时填入内容。

### Q3. `injection_position` 的含义是什么？

`position=0` 表示 Relative：条目按 Prompt Manager 拖拽列表位置进入整体 messages。  
`position=1` 表示 In-Chat：条目按 depth 插入聊天历史内部。

In-Chat depth 规则：

| depth | 插入位置 |
|---:|---|
| 0 | 最新消息之后 |
| 1 | 最新消息之前 |
| 2 | 倒数第二条之前 |

同一 role 与 depth 的条目按 order 分组。界面显示顺序为 User、AI Assistant、System。

### Q4. World Info 是否进入 MVP？

MVP 保留 World Info 的动态槽位和 trace 接口。完整世界书扫描器进入后续阶段，因为样本 JSON 本身只包含 preset，没有外部 lorebook 文件。

MVP 支持这些槽位：

```ts
type DynamicPromptSlots = {
  worldInfoBefore?: string;
  worldInfoAfter?: string;
  worldInfoExamples?: string[];
  worldInfoDepth?: InChatInjection[];
  authorNoteTop?: string;
  authorNoteBottom?: string;
  outlets?: Record<string, string>;
};
```

### Q5. 脚本如何进入设计？

脚本按种类建模，第一阶段先解析 metadata 和 trace。

```ts
type RuntimeHook =
  | RegexScriptHook
  | StScriptHook
  | JsRuntimeScriptHook
  | WorldInfoAutomationHook;
```

样本统计：

| 样本 | regex_scripts | tavern_helper.scripts |
|---|---:|---:|
| 夏瑾 | 9 | 0 |
| Hana | 14 | 2 |
| 双人成行 | 24 | 5 |

`regex_scripts` 影响 prompt、markdown、输入或输出清洗。`tavern_helper.scripts` 多为 JS helper、UI、CoT 清洗、格式修复等运行时脚本。Preset2Agent 首阶段记录它们，后续通过沙箱或等价 parser 迁移其行为。

### Q6. MVP 的验收目标是什么？

MVP 的验收目标是：给定 preset JSON、选定 profile、角色卡占位内容、聊天历史和变量状态，输出与 ST 等价的 `PromptPlan + Trace`。

## Design

### Architecture

```mermaid
flowchart TD
  A[Preset JSON] --> B[PresetParser]
  B --> C[PromptRegistry]
  B --> D[PromptOrderProfiles]
  B --> E[RuntimeHooks]
  B --> F[ModelSettings]

  G[RuntimeState] --> H[GenerationCompiler]
  C --> H
  D --> H
  E --> H
  I[CharacterCard / Persona / History] --> H
  J[WorldInfoProvider] --> H

  H --> K[PromptPlan]
  K --> L[BudgetAllocator]
  L --> M[FinalMessages]
  M --> N[WriterAgent]
  N --> O[OutputParser]
  O --> P[StateUpdate]
  P --> G

  H --> Q[Trace]
  L --> Q
  O --> Q
```

### Data Model

```ts
type PresetBundle = {
  meta: PresetMeta;
  modelSettings: ModelSettings;
  promptRegistry: PromptRegistry;
  promptOrderProfiles: PromptOrderProfile[];
  runtimeHooks: RuntimeHook[];
  extensionState: ExtensionState;
};

type PromptNode = {
  id: PromptId;
  sourceIndex: number;
  name: string;
  identifier: string;
  role: PromptRole;
  content: string;
  enabled?: boolean;
  marker: boolean;
  systemPrompt?: boolean;
  forbidOverrides: boolean;
  injection: PromptInjection;
  tags: string[];
  source: 'preset-prompt' | 'dynamic-slot' | 'extension-prompt';
  raw: unknown;
};

type PromptInjection =
  | {
      mode: 'relative';
      position: 0;
      orderIndex: number;
    }
  | {
      mode: 'in-chat';
      position: 1;
      depth: number;
      order: number;
    };

type RuntimeState = {
  variables: VariableStore;
  chatMetadata: Record<string, unknown>;
  selectedProfile: number;
  selectedModules: Record<string, boolean>;
  seed?: number;
};

type VariableStore = {
  local: Record<string, string>;
  global: Record<string, string>;
  outlets: Record<string, string>;
};
```

### Macro System

Preset2Agent treats macros as executable effects. Rendering walks active prompt nodes in effective order, expands content, mutates the variable store, and records each macro event.

Supported MVP macros:

| Macro | Effect |
|---|---|
| `{{setvar::key::value}}` | store `value`, render empty string |
| `{{getvar::key}}` | render current variable value |
| `{{random::a,b,c}}` | choose one item with seedable RNG |
| `{{trim}}` | trim surrounding whitespace in current segment |
| `{{// comment}}` | render empty string and record comment |
| `{{lastusermessage}}` | render latest user message |
| `{{user}}`, `{{char}}` | render runtime names |
| `{{outlet::Name}}` | render named World Info outlet when present |

Trace shape:

```ts
type MacroTrace = {
  nodeId: string;
  macro: string;
  operation: 'setvar' | 'getvar' | 'random' | 'trim' | 'comment' | 'template' | 'outlet';
  key?: string;
  valueBefore?: string;
  valueAfter?: string;
  renderedText?: string;
};
```

### Prompt Compilation Pipeline

```mermaid
sequenceDiagram
  participant Parser
  participant Compiler
  participant Macro
  participant Budget
  participant Trace

  Parser->>Compiler: PromptRegistry + PromptOrderProfile
  Compiler->>Compiler: resolve active nodes from prompt_order
  Compiler->>Compiler: merge dynamic marker slots
  Compiler->>Macro: render active node content in effective order
  Macro->>Trace: macro timeline
  Compiler->>Compiler: assemble relative prompts
  Compiler->>Compiler: insert in-chat prompts into history
  Compiler->>Budget: allocate context budget
  Budget->>Trace: token allocation events
  Budget-->>Compiler: PromptPlan
```

Pipeline stages:

1. Parse preset JSON into registry, order profiles, hooks, settings.
2. Select profile by character id or profile strategy.
3. Resolve active nodes from profile entries.
4. Merge dynamic marker slots: world info, character card, persona, examples, history, post-history instructions.
5. Render macros in effective order and record `MacroTrace`.
6. Build relative messages following Prompt Manager order.
7. Insert in-chat prompts into history by depth, role, and order.
8. Apply `BudgetPolicy`: mandatory first, history newest-to-oldest, examples trimmed by policy.
9. Emit `PromptPlan` and `GenerationTrace`.

### PromptPlan

```ts
type PromptPlan = {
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

type PromptMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
  sourceNodeIds: string[];
  slot: RenderSlot;
};
```

### BudgetPolicy

```ts
type BudgetPolicy = {
  maxContextTokens: number;
  responseReserveTokens: number;
  mandatoryFirst: true;
  historyDirection: 'newest-to-oldest';
  exampleTrimStrategy: 'unpinned-first' | 'oldest-first';
  tokenCounter: TokenCounter;
};
```

MVP may use a deterministic approximate token counter. The `BudgetReport` records the counter type so later exact tokenizers can replace it.

### RawContentPolicy

The converter preserves source preset content as-is in the IR and trace. Parsing, ordering, macro expansion, and PromptPlan export keep every active module available for local virtual-fiction workflows. Runtime adapters may add environment-specific execution rules around model calls, but the compiler phase records source behavior without dropping modules by topic.

```ts
type RawContentPolicy = {
  preserveRawContent: true;
  preserveInactiveModules: true;
  classifications: Record<PromptId, ModuleClass>;
  transformations: ContentTransformation[];
};

type ModuleClass =
  | 'ordinary-writing'
  | 'format-control'
  | 'state-control'
  | 'adult-style'
  | 'bypass-style'
  | 'unknown';

type ContentTransformation =
  | { kind: 'pass-through'; nodeId: PromptId }
  | { kind: 'runtime-adapter'; nodeId: PromptId; adapter: string };
```

This keeps compilation faithful to the preset while preserving traceability for downstream runtime choices.

## Implementation Plan

### Phase 0: Design Spec

Deliverable: this document and user approval.

### Phase 1: Static Preset Replay for 夏瑾

Deliverables:

- `PresetParser` reads JSON.
- `PromptRegistry` and `PromptOrderProfile` are built separately.
- Effective active nodes match selected profile.
- Macro renderer supports MVP macro set.
- PromptPlan JSON exports active nodes, messages, variables, and trace.

Acceptance targets:

| Sample | Expected active prompts | Expected in-chat prompts |
|---|---:|---:|
| 夏瑾, profile 100001 | 32 | 0 |
| Hana, profile 100001 | 77 | 0 |
| 双人成行, profile 100001 | 76 | 1 |

Phase 1 implementation focuses on 夏瑾; Hana and 双人成行 serve as parser fixtures.

### Phase 2: Trace and Validation

Deliverables:

- `GenerationTrace` exporter.
- Snapshot tests for active node order.
- Macro timeline tests.
- Basic output parser for StatusBlock/action options/variable patch.

### Phase 3: In-Chat and Regex Metadata

Deliverables:

- In-chat prompt insertion by depth, role, and order.
- Regex script metadata parser.
- Regex stage trace events.
- 双人成行 fixture support for active in-chat prompt.

### Phase 4: WorldInfoProvider

Deliverables:

- WorldInfoEntry schema.
- keyword/regex/constant matcher.
- before/after/example/@D/AN/outlet routing.
- timed effects metadata and trace.

### Phase 5: Agent Runtime Loop

Deliverables:

- Writer agent adapter.
- Validator and critic orchestration.
- Post-processing state writeback.
- Optional quiet generation for summary/tracker.

## Examples

### Effective active prompt resolution

```ts
function resolveActiveNodes(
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

### Macro trace example

Input:

```txt
{{setvar::wordsCloud::不少于1000}}{{trim}}
剧情{{getvar::wordsCloud}}字。
```

Trace:

```json
[
  {
    "operation": "setvar",
    "key": "wordsCloud",
    "valueAfter": "不少于1000"
  },
  {
    "operation": "trim"
  },
  {
    "operation": "getvar",
    "key": "wordsCloud",
    "renderedText": "不少于1000"
  }
]
```

Rendered text:

```txt
剧情不少于1000字。
```

### PromptPlan fixture expectation

```json
{
  "meta": {
    "presetName": "夏瑾 双鱼座 Beta 0.40",
    "profileId": 100001,
    "generationType": "normal"
  },
  "activeNodeCount": 32,
  "inChatNodeCount": 0,
  "hasMacroTrace": true,
  "hasBudgetReport": true
}
```

## Trade-offs

1. Trace-first gives strong behavioral verification and delays full generation integration.
2. World Info starts as an interface because the preset samples lack lorebook files.
3. Regex and JS scripts start as metadata and trace events because direct execution needs sandbox design.
4. Token counting starts behind an interface so approximate counters and provider tokenizers share one API.
5. RawContentPolicy adds a classification step while preserving source modules as-is in compiler output.

## Acceptance Criteria

A design-complete Preset2Agent MVP satisfies these checks:

1. Parser reads all three sample JSON files.
2. Registry count matches sample prompt counts.
3. Selected profile resolves active prompt counts: 夏瑾 32, Hana 77, 双人成行 76.
4. Relative vs in-chat counts match fixtures.
5. Macro renderer records setvar/getvar/random/trim/comment/template events.
6. PromptPlan contains active nodes, dynamic slots, messages, variables, budget, and trace.
7. BudgetPolicy fills history newest-to-oldest after mandatory prompts.
8. OutputParser exposes hooks for StatusBlock, action options, and variable patch.
9. RuntimeHooks record regex scripts and helper scripts as traceable metadata.
10. RawContentPolicy preserves raw source content, classifies modules, and records pass-through/runtime-adapter decisions.

## User Review Questions

1. MVP 是否锁定为 “夏瑾 static preset replay → PromptPlan + Trace”？
2. World Info 是否进入 Phase 4，而 Phase 1 只保留接口与动态槽位？
3. JS helper scripts 是否先记录 metadata，后续再选择沙箱执行或等价迁移？
4. RawContentPolicy 是否作为 IR 的必选部分进入第一版 schema，并默认保留源模块 as-is？

用户确认后，下一步进入 implementation plan。

## Implementation Results

### Implemented files

src/types.ts, src/parser.ts, src/profile.ts, src/macro.ts, src/render.ts, src/budget.ts, src/cli.ts.

### Verification commands

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- \
  --preset "夏瑾 双鱼座 Beta 0.40.json" \
  --profile 100001 \
  --out .preset2agent/xiajin-plan.json \
  --latest-user-message "请扩写这一幕。" \
  --char Haruki \
  --user User
```

### Results

- **Typecheck**: passes (0 errors).
- **Tests**: 80 tests pass across 6 test files (cli, budget, macro, profile, parser, render).
- **Build**: passes (tsc -p tsconfig.json).
- **Parser**: reads all three sample JSON files (夏瑾 140 prompts, Hana 152, 双人成行 233).
- **Profile resolution**: 夏瑾 32 active, Hana 77 active, 双人成行 76 active + 1 in-chat prompt.
- **Macro renderer**: records setvar/getvar/random/trim/comment/template events.
- **CLI**: exports `.preset2agent/xiajin-plan.json` without errors.

### Plan shape verification

```json
{
  "profileId": 100001,
  "activeNodes": 32,
  "messages": 21,
  "macroEventsAtLeast11": true,
  "wordsCloud": "不少于1000"
}
```

All acceptance criteria from the design doc are satisfied for the Phase 1 MVP.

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

Phase 2 trace shape verification:

```json
{
  "planProfileId": 100001,
  "planActiveNodes": 32,
  "traceVersion": 1,
  "traceActiveNodes": 32,
  "traceMacroEvents": 34
}
```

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

Phase 3 trace shape verification:

```json
{
  "activeNodeCount": 32,
  "regexScriptCount": 9,
  "enabledRegexScriptCount": 8,
  "macroEventCount": 34
}
```

### Phase 4 World Info Activation Trace

Implemented files:

- `src/character-card.ts`
- `src/world-info.ts`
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

- `default_Seraphina.png` is parsed as the Phase 4 character fixture, and its embedded `Eldoria` character book maps to 4 World Info entries.
- World Info scan buffer supports scan depth, include names, and extra scan text.
- Matcher supports plaintext keys, slash regex keys, constants, and optional filter logic.
- Activation applies deterministic probability and token budget decisions.
- Routing supports before/after character definitions, example slots, Author's Note slots, @D in-chat injection, and outlets.
- Renderer merges activated World Info before macro rendering, so `{{outlet::Name}}` resolves in the same plan.
- Trace artifact records activation events, routing events, skip reasons, and WI budget usage.
- Default CLI trace without `worldInfo` input reports zero World Info activations, skips, and token usage.

### Phase 5 Implementation Results — 2026-05-19

Runtime loop implemented:

- `runPresetAgentTurn` renders a ST-compatible `PromptPlan`, builds a provider request, calls a `ChatCompletionProvider`, parses output, applies variable patches, and returns `RuntimeTurnResult`.
- `createOpenAICompatibleProvider` supports OpenAI-compatible Chat Completion endpoints with explicit request/response mapping (`temperature`, `top_p`, `max_tokens`, `stream`) and Bearer token auth.
- `applyVariablePatches` writes `{{setvar}}` and `{{setglobalvar}}` output patches into runtime state immutably via `structuredClone`.
- Runtime validators and critics run after output parsing and record review trace entries with pass/fail/warn status. Validator/critic execution is wrapped in try/catch to prevent a single broken hook from crashing the turn.
- `src/run-cli.ts` runs one deterministic turn with a mock response (`--mock-response`) or a real OpenAI-compatible endpoint (`--endpoint` / `--api-key`). Writes the full `RuntimeTurnResult` as JSON.
- State writeback merges `plan.variablesAfterRender` before applying output variable patches, ensuring macro-rendered variables from the plan phase are included in the final state. Patch ordering is local-to-global.

Public APIs and files:

| File | Type | Purpose |
|---|---|---|
| `src/provider.ts` | module | `createOpenAICompatibleProvider(options)` → `ChatCompletionProvider` |
| `src/runtime-state.ts` | module | `applyVariablePatches(state, patches)` → `RuntimeState` |
| `src/runtime.ts` | module | `runPresetAgentTurn(input)` → `RuntimeTurnResult`; types `RuntimeProviderOptions`, `RunPresetAgentTurnInput` |
| `src/run-cli.ts` | CLI | `npx tsx src/run-cli.ts --preset P --profile N --out O --user U --char C --model M [--mock-response R | --endpoint E]` |
| `src/types.ts` | types | `ProviderMessage`, `ProviderRequest`, `ProviderResponse`, `ProviderUsage`, `ChatCompletionProvider`, `RuntimeState`, `VariablePatch`, `RuntimeTurnResult`, `RuntimeTrace`, `RuntimeProviderTrace`, `RuntimeOutputTrace`, `RuntimeReviewResult`, `RuntimeReviewTrace`, `RuntimeReviewStatus`, `RuntimeValidator`, `RuntimeCritic` |

Verification:

| Command | Result |
|---|---|
| `npm run typecheck` | passed (0 errors) |
| `npm test` | 17 test files / 236 tests passed |
| `npm run build` | passed (`tsc -p tsconfig.json`) |
| `npx tsx .audit/st/generate-preset2agent-audit.ts` | no errors |
| `python3 .audit/st/compare-st-preset2agent.py` | `exactRoleContentByIndex 25/25`, `exactRuntimeRoleContentByIndex 25/25`, `allRoleContentEqual True`, `allRuntimeRoleContentEqual True` |

Test distribution:

| Test file | Tests |
|---|---|
| `tests/budget.test.ts` | 7 |
| `tests/character-card.test.ts` | 11 |
| `tests/cli.test.ts` | 2 |
| `tests/in-chat.test.ts` | 7 |
| `tests/macro.test.ts` | 20 |
| `tests/output-parser.test.ts` | 31 |
| `tests/parser.test.ts` | 11 |
| `tests/profile.test.ts` | 12 |
| `tests/provider.test.ts` | 4 |
| `tests/regex.test.ts` | 2 |
| `tests/render.test.ts` | 36 |
| `tests/render-world-info.test.ts` | 7 |
| `tests/runtime-state.test.ts` | 1 |
| `tests/runtime.test.ts` | 6 |
| `tests/run-cli.test.ts` | 3 |
| `tests/trace.test.ts` | 6 |
| `tests/world-info.test.ts` | 70 |

Deviations from plan:

1. **`RuntimeProviderTrace.model`**: Uses `input.response.model` instead of `input.request.model`. This captures the actual model the provider reported back rather than the requested model, which is more accurate for tracing.

2. **State writeback merges `plan.variablesAfterRender`**: The plan specified `applyVariablePatches(input.runtimeState, output.variablePatches)` directly, but the implementation first creates `stateAfterRender` by merging `plan.variablesAfterRender` (macro-rendered variables from the compilation phase) before applying output patches. This ensures that `{{setvar}}` macros executed during prompt rendering are visible in the post-turn state.

3. **Validator/critic error handling**: The plan's `runReviews` loop does not include try/catch. The implementation wraps each validator and critic invocation in try/catch, recording failures as `status: 'fail'` review traces rather than aborting the turn.

4. **CLI argument parsing**: The plan shows simple `i += 2` iteration. The implementation adds argument parity validation, flag-format enforcement (`--prefix` required), and strict profile integer validation with `Number.isFinite` and `Number.isInteger` checks.

5. **CLI test count**: The plan specified one CLI test. The implementation includes three (mock-response run, missing-endpoint error, invalid-profile rejection) for edge-case coverage.

6. **Audit generator**: The plan specified a `runtimeResult` variable name but the actual implementation uses `result` in `generate-preset2agent-audit.ts`. The comparison script extracts `providerRequest.messages` from the runtime result as planned.
