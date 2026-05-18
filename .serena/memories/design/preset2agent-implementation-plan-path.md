# Preset2Agent Implementation Plan Path

MVP implementation plan 已写入：

`docs/superpowers/plans/2026-05-18-preset2agent-mvp-static-replay.md`

范围：MVP Static Preset Replay for 夏瑾。

计划重点：
- 创建最小 TypeScript/Vitest 项目
- 建立 PresetBundle、PromptRegistry、PromptOrderProfile、RuntimeHook、PromptPlan 类型
- 解析三个样本 JSON 并验证 registry/profile/active counts
- 处理 duplicate identifier 诊断
- 实现 macro renderer 与 PromptPlan renderer
- 输出 CLI JSON trace
- 运行验证命令

配套更新：
- `AGENTS.md` 增加 source preset preservation 本地项目规则
- `docs/superpowers/specs/2026-05-18-preset2agent-design.md` 已改为 RawContentPolicy，保留源模块 as-is
