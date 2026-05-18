# MVP 实现计划：夏瑾 Preset → Agent

## Phase 1: 项目骨架

创建 TypeScript 项目结构：

```
preset2tavern/
├── src/
│   ├── types.ts              # 所有类型定义
│   ├── parser.ts             # ST JSON → ParsedPreset
│   ├── ir-builder.ts         # ParsedPreset → PresetIR
│   ├── macro-expander.ts     # 宏展开引擎
│   ├── renderer.ts           # IR + RuntimeState → PromptPlan
│   ├── validator.ts          # 输出校验
│   ├── module-detector.ts    # 从条目名称自动识别模块
│   ├── safety-filter.ts      # 安全策略过滤
│   └── index.ts              # 入口
├── test/
│   ├── parser.test.ts
│   ├── macro-expander.test.ts
│   ├── renderer.test.ts
│   └── fixtures/             # 测试夹具
├── data/
│   ├── 夏瑾 双鱼座 Beta 0.40.json
│   ├── 【Hana】繁花v3.2.json
│   └── 双人成行 V6.1—向斜阳.json
├── package.json
├── tsconfig.json
└── vitest.config.ts
```

技术栈：TypeScript + Vitest + tsx (运行)

## Phase 2: Parser + IR Builder（核心）

实现夏瑾 JSON → PresetIR 的完整链路：

### Step 1: 类型定义 (types.ts)
- 实现 PresetIR 及相关类型

### Step 2: Parser (parser.ts)
- 解析 ST JSON 顶层结构
- 提取模型参数
- 提取 prompts 数组
- 提取 extensions (variables, SPreset)

### Step 3: Macro Expander (macro-expander.ts)
- 解析 content 中的宏语法
- 生成 ContentAst + ParsedEffect[]
- 支持的宏：setvar, getvar, random, trim, lastusermessage, //注释, {{user}}, {{char}}

### Step 4: IR Builder (ir-builder.ts)
- 将 ST prompts 转为 PromptNode[]
- 识别 marker 占位符
- 推导 SemanticRole
- 提取变量定义
- 识别模块分组
- 构建 RenderPlan
- 提取 OutputContract
- 构建 SafetyPolicy

### Step 5: Module Detector (module-detector.ts)
- 从 name 的 emoji 前缀自动检测模块
- 从内容中的"单选""只能开一个"等文本检测约束
- 识别开始/结束配对

## Phase 3: Renderer + Validator

### Step 6: Renderer (renderer.ts)
- 输入：PresetIR + RuntimeState
- 输出：PromptPlan（结构化的 prompt 片段数组）
- 逻辑：
  1. 过滤 enabledModules → active nodes
  2. 按 SlotType 分组
  3. 每组内按 depth→order 排序
  4. 运行时展开 getvar
  5. 输出各 slot 的最终文本

### Step 7: Validator (validator.ts)
- 输入：生成的文本 + OutputContract
- 输出：ValidationResult { passed, issues[] }
- 检查项：字数、格式标签、状态栏、禁词、行动选项

## Phase 4: Safety Filter

### Step 8: Safety Filter (safety-filter.ts)
- 识别 NSFW/破限模块
- 生成 SafetyPolicy
- 提供替代内容生成

## Phase 5: 测试

### Step 9: 测试
- parser 测试：验证 140 条目全部解析
- macro 测试：验证所有宏展开
- renderer 测试：验证 PromptPlan 结构
- validator 测试：验证格式检查
- 端到端测试：夏瑾预设 → 完整 IR → 渲染

## 验收标准
1. 解析夏瑾 140 条目不丢失信息
2. setvar/getvar 宏正确展开
3. marker 占位符正确识别
4. 按 depth/order 排序正确
5. 渲染输出结构清晰
6. 测试通过
