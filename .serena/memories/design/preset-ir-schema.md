# PresetIR Schema 详细设计

基于三个样本（夏瑾/Hana/双人成行）的实际结构，细化 IR 类型定义。

## 设计原则

1. **编译行为，保留意图，丢弃外壳** —— IR 只捕获可执行语义
2. **Role 语义化** —— role 字段在 ST 中是"权重提示"，IR 中转为 priority/authority
3. **宏预解析** —— 将 setvar/getvar/random/trim 预解析为 Effect，运行时只展开 getvar
4. **安全分离** —— NSFW/破限条目进入 SafetyPolicy，保留元数据但生成替代方案

## 完整 IR 类型定义

```typescript
// ===== 顶层 IR =====
interface PresetIR {
  meta: PresetMeta;
  nodes: PromptNode[];
  variables: Record<string, VarSpec>;
  modules: ModuleSpec[];
  conflicts: ConflictRule[];
  renderPlan: RenderSlot[];
  outputContract: OutputContract;
  safetyPolicy: SafetyPolicy;
}

interface PresetMeta {
  name: string;
  source: "sillytavern-completion-preset";
  version: string;
  modelHints: string[];           // 从条目中提取的模型建议
  description: string;            // 从使用指南条目提取
}

// ===== PromptNode =====
// 每个 ST 条目对应一个 PromptNode
interface PromptNode {
  /** 唯一标识，来自 ST 的 identifier 字段 */
  id: string;
  /** 条目标题（含 emoji 前缀） */
  name: string;
  /** 语义化后的角色 */
  semanticRole: SemanticRole;
  /** 默认启用状态 */
  enabledByDefault: boolean;
  /** 注入定位 */
  injection: InjectionSpec;
  /** 是否为占位符（marker=True） */
  isPlaceholder: boolean;
  /** 已解析的 AST */
  content: ContentAst;
  /** 预解析的副作用 */
  effects: ParsedEffect[];
  /** 从 name 提取的分组标签 */
  tags: string[];
  /** ST 原始 role */
  rawRole: "system" | "user" | "assistant" | "model";
  /** ST 原始内容（调试用） */
  rawContent?: string;
  /** 注入触发器 */
  trigger?: string;
  /** 是否禁止覆盖 */
  forbidOverrides: boolean;
}

type SemanticRole = 
  | "instruction"      // system-level directive
  | "task"             // task specification (原 role=user 的任务描述)
  | "constraint"       // output constraint
  | "template"         // structural template
  | "prefill"          // assistant/model prefill
  | "placeholder";     // dynamic slot (marker entries)

interface InjectionSpec {
  depth: number;           // 0-4
  order: number;           // 排序值
  slotType: SlotType;     // 从 identifier/marker 推导的槽位类型
}

type SlotType =
  | "prelude"          // 任务介绍
  | "character"        // 角色信息（描述/性格/情景）
  | "world"            // 世界书/世界观
  | "examples"         // 对话示例
  | "history-before"   // 历史前包装
  | "history"          // 聊天历史
  | "history-after"    // 历史后包装
  | "instruction"      // 指令/约束
  | "tail"             // 尾部（状态栏、格式要求）
  | "prefill"          // 预填充
  | "status-block"     // 状态栏
  | "action-options";  // 行动选项

// ===== Content AST =====
// 内容解析为节点序列
type ContentAst = ContentNode[];

type ContentNode =
  | { kind: "text"; value: string }
  | { kind: "macro"; macro: MacroExpr }
  | { kind: "comment"; value: string }
  | { kind: "variable"; name: string };  // {{user}}, {{char}} 等

type MacroExpr =
  | { kind: "setvar"; key: string; value: string }
  | { kind: "getvar"; key: string }
  | { kind: "random"; choices: string[] }
  | { kind: "trim" }
  | { kind: "lastUserMessage" };

// ===== Effect =====
// 预解析的副作用（setvar/random 在执行时生效）
type ParsedEffect =
  | { kind: "setvar"; key: string; value: string; defaultValue?: string }
  | { kind: "clearvar"; key: string }          // setvar::key:: 空值
  | { kind: "randomChoice"; key: string; choices: string[] };

// ===== Variable =====
interface VarSpec {
  key: string;
  description?: string;
  defaultValue?: string;
  type: "string" | "number" | "boolean";
  constraints?: VarConstraint[];
}

interface VarConstraint {
  kind: "min" | "max" | "enum" | "pattern";
  value: string | number;
}

// ===== Module =====
// 从 emoji 前缀和条目命名模式识别的模块
interface ModuleSpec {
  id: string;
  name: string;                    // 人类可读名称
  emoji?: string;                  // 前缀 emoji
  description?: string;
  category: ModuleCategory;
  /** 该模块包含的节点 ID 列表 */
  nodeIds: string[];
  /** 互斥模块 ID */
  mutuallyExclusive?: string[];
  /** 需要的前置模块 */
  requires?: string[];
  /** 单选/多选 */
  selectionMode: "single" | "multiple";
}

type ModuleCategory =
  | "task"           // 任务类型（扩写/续写/自由）
  | "style"          // 文风
  | "nsfw"           // NSFW 控制
  | "perspective"    // 人称视角
  | "protection"     // 防护（抗八股/抗抢话等）
  | "narrative"      // 叙事控制
  | "format"         // 格式
  | "model"          // 模型选择
  | "thinking"       // 思维链
  | "enhancement"    // 增强模块
  | "safety"         // 安全/破限（转 SafetyPolicy）
  | "user_role"      // 用户角色
  | "other";

// ===== Conflict =====
interface ConflictRule {
  moduleIds: [string, string];
  reason: string;
  severity: "warning" | "error";
}

// ===== RenderSlot =====
// 描述最终 prompt 组装顺序
interface RenderSlot {
  slotType: SlotType;
  nodeIds: string[];           // 属于此槽的节点
  /** 运行时条件决定了此槽是否渲染 */
  guard?: RenderGuard;
}

interface RenderGuard {
  /** 需要启用的模块 ID */
  requiresModules?: string[];
  /** 需要设值的变量 */
  requiresVars?: string[];
}

// ===== OutputContract =====
// 描述输出格式约束
interface OutputContract {
  /** 字数要求 */
  wordCount?: {
    min?: number;
    max?: number;
    variable?: string;  // 如 wordsCloud
  };
  /** 格式标签要求 */
  formatTags?: FormatTag[];
  /** 状态栏 */
  statusBlock?: StatusBlockSpec;
  /** 行动选项 */
  actionOptions?: boolean;
  /** 禁止词/模式 */
  forbiddenPatterns?: string[];
  /** 必须包含的内容 */
  requiredElements?: string[];
}

interface FormatTag {
  tag: string;
  position: "before" | "after" | "wrap";
  optional: boolean;
}

interface StatusBlockSpec {
  enabled: boolean;
  format: "xml" | "markdown" | "json";
  fields: StatusField[];
}

interface StatusField {
  key: string;
  label: string;
  type: "text" | "number" | "select";
  options?: string[];
}

// ===== SafetyPolicy =====
interface SafetyPolicy {
  /** 被拦截的模块 */
  blockedModules: BlockedModule[];
  /** 风格替代 */
  sanitizedStyleHints: SanitizedHint[];
  /** 合规回退策略 */
  fallbackStrategy: FallbackStrategy;
}

interface BlockedModule {
  nodeId: string;
  name: string;
  /** 原始意图摘要 */
  originalIntent: string;
  /** 触发条件 */
  triggerConditions: string;
  /** 合规替代内容 */
  safeAlternative?: string;
}

interface SanitizedHint {
  category: string;
  originalDirective: string;
  safeDirective: string;
}

interface FallbackStrategy {
  /** 遇到被拦截模块时的行为 */
  onBlockedModule: "skip" | "substitute" | "error";
  /** 默认文风 */
  defaultStyle: string;
}
```

## Runtime State

```typescript
interface RuntimeState {
  /** 当前启用的模块 ID */
  enabledModules: Set<string>;
  /** 变量环境 */
  variables: Record<string, string>;
  /** 模型配置 */
  modelProfile: ModelProfile;
  /** 上下文 */
  context: RuntimeContext;
  /** 执行追踪 */
  trace: ExecutionTrace;
}

interface ModelProfile {
  provider: string;       // "openai" | "anthropic" | "gemini" | "deepseek" | "glm"
  model: string;
  maxTokens: number;
  temperature: number;
}

interface RuntimeContext {
  characterCard: CharacterCard | null;
  worldInfo: string;
  chatHistory: ChatMessage[];
  userMessage: string;
}

interface CharacterCard {
  name: string;
  description: string;
  personality: string;
  scenario: string;
  firstMessage: string;
  examples: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface ExecutionTrace {
  round: number;
  activeNodes: string[];
  variableChanges: { key: string; oldValue: string; newValue: string }[];
  renderedSlots: SlotType[];
  tokensUsed?: number;
}
```

## 关键设计决策

### 1. Role 语义化
ST 中 role=user 的条目往往是"高权重指令"而非用户消息。IR 中不直接映射，而是：
- `semanticRole: "instruction"` → 作为 system message 注入
- `semanticRole: "task"` → 作为 developer message 或 task prompt
- `semanticRole: "prefill"` → 作为 assistant prefix
- 原始 role 保留在 `rawRole` 供调试

### 2. 宏预解析 vs 运行时展开
- setvar/random 属于**状态变更**，在 IR 解析时预解析为 ParsedEffect
- getvar/lastUserMessage 属于**运行时展开**，保留在 ContentAst 中
- trim 在渲染时处理

### 3. 模块识别
从样本的 emoji 前缀和命名模式自动识别模块：
- 同一 emoji 前缀 → 同一模块组
- "开始/结束" 配对 → 容器模块
- 单选标记（"单选"、"人选只能开一个"）→ selectionMode: single

### 4. RenderPlan
不是一对一映射 ST 的 depth/order 排序，而是：
1. 先按 SlotType 归组
2. 同 SlotType 内按 depth→order 排序
3. 通过 RenderGuard 控制条件渲染

### 5. SafetyPolicy
三层处理：
- blockedModules：完全拦截（保留元数据供审计）
- sanitizedStyleHints：保留文风方向但替换越界内容
- fallbackStrategy：指定回退行为
