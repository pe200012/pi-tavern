# SillyTavern 补全预设样本分析

基于三个样本的深度结构分析：夏瑾（140条目）、Hana（152条目）、双人成行（233条目）。

## JSON 顶层结构（通用）

所有预设都遵循 ST 预设格式：
- 标准模型参数：temperature, frequency_penalty, presence_penalty, top_p, top_k, etc.
- `prompts`: 核心——提示词条目数组
- `prompt_order`: 角色特定排序 `[{character_id, order}]`
- `extensions`: 包含 SPreset (ChatSquash, RegexBinding, MacroNest, ToolBindings), regex_scripts, tavern_helper (scripts, variables)

## Prompt 条目 Schema

| 字段 | 夏瑾 | Hana | 双人成行 | 说明 |
|------|------|------|---------|------|
| name | ✓ | ✓ | ✓ | 条目标题（含emoji前缀分组） |
| role | ✓ | ✓ | ✓ | system/user/assistant/model |
| content | ✓ | ✓ | ✓ | 实际提示词内容 |
| identifier | ✓ | ✓ | ✓ | 用途标识 |
| injection_position | ✓ | ✓ | ✓ | 全部为 0 |
| injection_depth | ✓ | ✓ | ✓ | 0-4，控制优先级 |
| injection_order | ✓ | ✓ | ✓ | 同 depth 内排序，范围 0~1e18 |
| forbid_overrides | ✓ | ✓ | ✓ | True/False/None |
| enabled | 部分 | 部分 | ✓ | 启用开关 |
| system_prompt | ✓ | ✓ | ✓ | 系统提示名称 |
| marker | 部分 | 部分 | ✓ | 占位符标记 |
| injection_trigger | ✓ | ✓ | ✓ | 触发条件 |

关键发现：
- marker=True 条目是占位符（Chat Examples, Chat History, World Info, Char Description 等），内容为空字符串
- enabled 字段在夏瑾和Hana中部分缺失，双人成行中全部存在
- 大部分 role=user 条目实际是"指令"，并非真实用户消息

## 三个预设对比

### 夏瑾 双鱼座 Beta 0.40（140条目）
- 角色：user:127, system:8, model:5
- 宏：setvar:12, getvar:7, random:1, trim:8
- 定位：扩写/续写任务预设
- 核心变量：wordsCloud(字数), formatCtrlTop/Bot, harukiTap, cotBegin, JailbreakPrompt
- 模块：文风(10+)、NSFW控制、格式/模板、抗模式(10+)、叙事模式

### Hana 繁花 v3.2（152条目）
- 角色：system:141, assistant:2, user:9
- 宏：setvar:80, getvar:13, random:4, trim:1
- 定位：角色框架 + 花语模块化文风
- 核心变量：Erase系列(开关)、StoryStyle系列、Function系列、NSFW系列、Angle、Choice1
- 模块：13种花语文风、防护模块(8种)、视角(3种)、故事风格(4种)
- 模式：开始/结束标记对 + 清空式初始化

### 双人成行 V6.1—向斜阳（233条目）
- 角色：system:229, assistant:3, user:1
- 宏：setvar:137, getvar:23, random:1, trim:21
- 定位：大型模块化开关矩阵 + 多模型
- 核心变量：base_writing, base_style, sub_style, pov_target, word_count, cot系列, claude/gemini/glm
- 模块：30+一级模块组，文风30+种，COT 9种，身体部位特化7种

## 核心机制

### 变量作为开关
setvar 值为空=关闭，有值=开启

### 分层排序
injection_depth (0-4) 分大层，injection_order 同层排序，marker=True 为占位符

### 宏展开
setvar/getvar, random, trim, lastusermessage, //注释

### 角色语义
IR 中应 normalise role → priority/authority，而非直接映射到 API role

## MVP 起点：夏瑾
条目少、变量少、宏简单、结构清晰。
核心链路：解析 140 条目 → 识别 marker 占位符 → 解析 setvar/getvar → 按 depth/order 排序渲染 → 校验输出格式。
