# Preset2Agent 最终设计复审

## Background

项目目标：把 SillyTavern 补全预设、常见提示词模板、世界书路由、脚本/正则辅助机制转换成 agent 可执行的运行时策略包。

已分析样本：
- 夏瑾 双鱼座 Beta 0.40
- Hana 繁花 v3.2
- 双人成行 V6.1—向斜阳

已核对 ST 官方 Prompt Manager / World Info 文档与源码变更摘要：Prompt Manager 区分 Relative 与 In-Chat，World Info 支持 @D、Outlet、Automation ID、Timed Effects。

## Problem

最初方案把 preset 看成 prompt 条目排序器。修正后确认：ST 一次生成是事件驱动 prompt compilation pipeline，社区组合下是有状态 loop。

项目设计总体方向正确：应该做 compiler + runtime + trace，而不是导出单个大 prompt。

## Questions and Answers

### Q1: 当前 IR 是否覆盖 ST 真实流程？
A: 基本覆盖。PromptNode、WorldInfoEntry、ScriptHook、VariableStore、RenderSlot、BudgetPolicy、OutputParser 方向正确。需要补充 RegexScript、PromptOrderProfile、TraceEvent。

### Q2: MVP 从夏瑾开始是否合理？
A: 合理。按 prompt_order 的有效启用状态，夏瑾当前活跃条目约 32 个，全部 position=0 relative，无 tavern_helper scripts，复杂度最低。

### Q3: 原分析里最大的错误是什么？
A: active prompts 计算错误。prompts[] 是 registry，prompt_order[].order 才是实际布局和启用状态。夏瑾和 Hana 的 prompts[].enabled 大量为 false，但 prompt_order 中许多条目实际启用。

### Q4: World Info 是否要放入 MVP？
A: MVP 需要保留 World Info 动态槽位与 trace 接口，但可以先不实现完整 WI 扫描器。样本 JSON 本身没有世界书条目文件，完整 WI 需要外部 lorebook 数据。

### Q5: 脚本是否要放入 MVP？
A: MVP 至少需要解析 regex_scripts 元数据并在 trace 中记录。tavern_helper.scripts 多为 JS/界面/COT 清洗脚本，应作为 RuntimeHook 分类，而不是直接执行。

## Design Review Findings

### 正确的部分

1. 项目定位正确：prompt compiler + writing runtime。
2. ST 生成流程应拆成 Script → CoreChat → WorldInfo → PromptManager → Budget → Generation → PostProcess。
3. IR 需要表达 prompt 节点、变量环境、世界书、脚本钩子、预算策略、输出解析。
4. writer / critic / validator / statekeeper 的职责拆分合理。
5. Trace-first 策略正确：每轮记录 active prompts、active WI entries、script hooks、final messages、budget。

### 需要修正的部分

#### 1. PromptRegistry 与 PromptOrderProfile 必须分离

```ts
type PromptRegistry = Record<PromptId, PromptNode>

type PromptOrderProfile = {
  characterId: number
  entries: Array<{
    identifier: PromptId
    enabled: boolean
  }>
}
```

解析时使用 prompt_order 决定实际顺序与启用状态，再回查 prompts[] 获取内容。

#### 2. effective enabled 规则

优先级：
1. selected PromptOrderProfile 的 entry.enabled
2. PromptNode.enabled 作为 fallback
3. 内置 marker prompt 默认启用，但内容来自动态槽位

#### 3. injection_position 语义

- position=0: Relative，按 Prompt Manager 列表位置进入 messages
- position=1: In-Chat，按 depth 插入聊天历史内部

样本验证：
- 夏瑾：140/140 relative，当前活跃 32 relative
- Hana：152/152 relative，当前活跃 77 relative
- 双人成行：230 relative + 3 in-chat，当前活跃 75 relative + 1 in-chat

#### 4. Macro evaluation 需要按渲染顺序执行

setvar/getvar 是副作用系统。渲染器需要记录 macro timeline：

```ts
type MacroTrace = {
  nodeId: string
  operation: 'setvar' | 'getvar' | 'random' | 'trim' | 'comment' | 'template'
  key?: string
  valueBefore?: string
  valueAfter?: string
  renderedText?: string
}
```

#### 5. ScriptHook 需要拆分类别

```ts
type RuntimeHook =
  | RegexScriptHook
  | StScriptHook
  | JsRuntimeScriptHook
  | WorldInfoAutomationHook
```

样本中：
- 夏瑾：9 regex scripts，0 tavern_helper scripts
- Hana：14 regex scripts，2 JS helper scripts
- 双人成行：24 regex scripts，5 JS helper scripts

#### 6. WorldInfoEntry 属于完整 runtime schema，MVP 可先做接口

MVP 先保留动态槽位：worldInfoBefore、worldInfoAfter、worldInfoExamples、worldInfoDepth、authorNote、outlets。
完整 WI 扫描器进入第二阶段。

#### 7. BudgetPolicy 需要接口化

```ts
type BudgetPolicy = {
  maxContextTokens: number
  responseReserveTokens: number
  mandatoryFirst: boolean
  historyDirection: 'newest-to-oldest'
  exampleTrimStrategy: 'unpinned-first' | 'oldest-first'
}
```

TokenCounter 先抽象为接口，MVP 可用近似估算，trace 保留 tokenSource。

#### 8. 安全策略必须内置

转换器应保留模块元数据与原始内容摘要，对越界/破限/显式色情等模块执行 policy adapter：blocked_module、sanitized_style_hint、safe_fallback、refusal_test_case。

## Revised Architecture

```mermaid
flowchart TD
  A[Preset JSON] --> B[PresetParser]
  B --> C[PromptRegistry]
  B --> D[PromptOrderProfile]
  B --> E[RegexScriptHooks]
  B --> F[RuntimeConfig]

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

## Revised MVP Scope

### MVP-0: Static Preset Replay for 夏瑾

Goal: 在无外部世界书、无脚本执行的前提下，复现 ST Prompt Manager 的有效 active prompt plan。

包含：
- 读取 prompts[] registry
- 读取 selected prompt_order profile
- 生成 active node list
- 展开 setvar/getvar/random/trim/comment/template macros
- 保留 marker dynamic slots
- 输出 PromptPlan + MacroTrace
- 简单 BudgetPolicy（mandatory + newest-to-oldest history shell）

不包含：
- 完整 WI 激活扫描器
- JS helper script 执行
- 向模型发起真实生成
- 完整 tokenization 精确预算

### MVP-1: Runtime Trace + OutputParser

加入：
- StatusBlock / action options parser
- regex_scripts metadata parser
- trace JSON export
- 双人成行 in-chat prompt support

### MVP-2: WorldInfo Provider

加入：
- WI entry schema
- keyword/regex/constant matching
- depth/outlet/an position routing
- timed effects metadata

## Examples

### Good: active prompt resolution

```ts
const registry = parsePrompts(preset.prompts)
const profile = selectPromptOrderProfile(preset.prompt_order, characterId)
const activeNodes = profile.entries
  .filter(entry => entry.enabled)
  .map(entry => registry[entry.identifier])
```

### Bad: registry enabled as source of truth

```ts
const activeNodes = preset.prompts.filter(prompt => prompt.enabled)
```

这个会误判夏瑾和 Hana。

## Trade-offs

1. Trace-first 提高验证能力，MVP 会多写结构化输出。
2. WorldInfo 延后实现可以快速跑通夏瑾，但需要在 schema 中提前预留动态槽位。
3. 精确 token 预算依赖 provider tokenizer，MVP 使用接口抽象降低阻塞。
4. JS helper scripts 直接执行风险高，先做分类与元数据记录更稳。

## Final Assessment

设计方向正确，实施顺序需要调整为：先做 ST Prompt Manager 的可回放编译器，再扩展 WorldInfo 和脚本 loop。MVP 的验收目标应从“生成同样文本”改为“生成与 ST 等价的 PromptPlan + Trace”。
