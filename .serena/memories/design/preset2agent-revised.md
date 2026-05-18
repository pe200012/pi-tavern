# Preset2Agent 修正设计（基于 ST 源码级生成流程分析）

## 关键修正

之前的设计只覆盖了 Prompt Manager 的表层结构（depth/order/role 排序），完全遗漏了 ST 真实的 7 阶段事件驱动管线。

## ST 真实的一次生成流程（7 阶段）

### Phase 1: Script Phase（脚本阶段）
- **Pre-user QR**：发送前脚本改写输入、设置变量、切换 preset、写入临时 prompt
- 管理局部变量、全局变量、chat metadata
- 执行 slash commands

### Phase 2: Core Chat Phase（核心聊天构造）
- 从当前 chat 筛出可用消息（剔除系统消息）
- 每条消息走 regex placement、附件内容追加、media 标题追加、reasoning 拼接
- 读取角色卡字段（description, personality, scenario, persona, examples, jailbreak）
- 运行 generation interceptors

### Phase 3: World Info Phase（世界书扫描）
- **扫描输入**：coreChat 反转 + persona + character description + personality + depth prompt + scenario + creator notes
- **激活机制**：keyword / regex / vector / constant matching + timed effects (sticky/cooldown/delay)
- **输出位置**：
  - before/after Char Defs
  - before/after Example Messages
  - @D 深度注入（可按 depth 插入聊天历史，指定 system/user/assistant role）
  - Top/Bottom of Author's Note
  - Outlet（保存到命名 outlet，由 {{outlet::Name}} 宏手动拉取）
- Automation ID 触发 Quick Reply

### Phase 4: Prompt Manager Phase（提示词组装）
**关键修正**：injection_position 有两种模式，不是全部为 0！

- **relative (position=0)**：按拖拽列表位置进入整体 messages 结构
  - 包括 Main Prompt、World Info before/after、Persona、Character Description、Personality、Scenario、Enhance Definitions、Auxiliary Prompt、Chat Examples、Post-History Instructions
  - marker=True 的条目是动态内容注入槽位

- **in-chat (position=1)**：按 depth 插入聊天历史**内部**
  - depth 0 = 最新消息之后
  - depth 1 = 最新消息之前
  - depth 2 = 倒数第二条之前
  - 同 role 和 depth 的 prompt 按 order 组合

- 合并动态 prompt（worldInfo、角色描述、persona、quiet prompt、group nudge、bias、summary、authors note、vectors memory、smart context）
- 应用 preset 里的 role/depth/order override
- 处理 forbid_overrides 限制

### Phase 5: Budget Phase（Token 预算分配）
- Mandatory prompts 先占预算
- 历史从**新到旧**倒序填充（不是全量！）
- Examples 数量可裁剪
- 旧历史按策略移除
- 处理 names behavior、media inline、tool calls、reasoning signature

### Phase 6: Generation Phase（API 调用）
- Chat Completion 路径：组装 messages 数组
- Text Completion 路径：story string + examples + chat string
- 支持 quiet generation / continue / swipe / regenerate

### Phase 7: Post-processing Phase（后处理）
- 清洗回复、保存消息
- **Post-bot QR**：解析 AI 输出，提取状态栏/好感度/地点/时间/任务 flag
- 写回变量或 lorebook entry
- 必要时触发 quiet generation 总结/记忆压缩
- 触发 tool call / auto-continue / post events

## 社区模组组合后的增强流程

```
Pre-user QR
  → 读取输入、局部变量、上一轮状态
  → setvar / setglobalvar / 切换 preset / 写入 world info

World Info router
  → regex/关键词/角色名/状态变量激活条目
  → 输出 prompt fragments / outlets / depth injections
  → 同 Automation ID 触发 QR

Main generation
  → Prompt Manager + WI + history 正常组装
  → 模板要求输出正文 + status block + choices + variable patch

Post-bot QR
  → 解析 AI 输出
  → 提取状态栏/好感度/地点/时间/任务 flag
  → 写回变量或 lorebook entry
  → 必要时触发 quiet generation
```

这实际上是一个**有状态的多阶段 loop**，不是单次 prompt 组装。

## 修正后的 IR 设计

IR 应包含这些核心结构：

1. **PromptNode**：单个提示词条目（含 injection_position 区分 relative/in-chat）
2. **WorldInfoEntry**：世界书条目（触发条件、输出位置、timed effects）
3. **ScriptHook**：Pre/Post QR 钩子（变量操作、状态转换）
4. **VariableStore**：变量环境（局部/全局/chat metadata）
5. **RenderSlot**：渲染槽位（relative positions + in-chat depth layers）
6. **BudgetPolicy**：Token 预算策略（mandatory first, history newest-to-oldest）
7. **OutputParser**：输出解析器（status block, action options, variable patch）

## 修正后的 Agent Loop

```
1. [Script Phase] 执行 pre-generation hooks
   - 加载 RuntimeState（变量、配置）
   - 执行 pre-user 脚本（setvar, 切换模块等）

2. [World Info Phase] 扫描并激活世界书条目
   - 基于用户输入 + 角色卡 + 历史的关键词/regex/vector 匹配
   - 产出 before/after/examples/depth/outlet 注入片段

3. [Core Chat Phase] 构造聊天上下文
   - 筛选消息、应用 regex、追加附件、拼接 reasoning

4. [Prompt Manager Phase] 组装最终 prompt plan
   - 读取 preset prompts + prompt_order
   - 区分 relative 和 in-chat 条目
   - 按 depth/order/role 排序
   - 合并世界书 fragment
   - 展开 setvar/getvar/random/trim 宏

5. [Budget Phase] Token 分配
   - mandatory 先占预算
   - 历史从新到旧填充
   - 裁剪 examples/旧历史

6. [Generation Phase] 调用 writer agent

7. [Output Phase] 校验输出
   - validator 检查格式/字数/禁词/StatusBlock
   - critic agent 检查风格/复读/抢话

8. [Post Phase] 后处理
   - 解析 StatusBlock / action options / variable patch
   - 写回 RuntimeState
   - 触发 summary/memory compression 等后续生成
```

## MVP 修正

原计划从夏瑾开始做 "解析 → IR → 渲染 → 校验" 的闭环。修正后需增加：

1. **injection_position 区分**：夏瑾全部条目 pos=0 是 relative 模式，但需支持 in-chat 语义
2. **Token budget 模拟**：从新到旧填充历史
3. **Post-processing parse**：解析 StatusBlock / 行动选项
4. **可回放 trace**：每轮记录 active prompts、active WI entries、script hooks、final messages、token budget

这样才能覆盖真实 ST 场景，而非只导出一个简化的大 prompt。
