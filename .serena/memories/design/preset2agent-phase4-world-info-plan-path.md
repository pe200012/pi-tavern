# Preset2Agent Phase 4 World Info Plan Path

Phase 4 implementation plan 已写入：

`docs/superpowers/plans/2026-05-18-preset2agent-phase4-world-info.md`

用户追加要求：使用 `default_Seraphina.png` 作为测试角色。

计划已按此修订：
- 添加 `src/character-card.ts`：读取 SillyTavern PNG card 的 `chara` / `ccv3` tEXt chunks，优先 `ccv3`。
- 添加 `tests/character-card.test.ts`：验证 `default_Seraphina.png` 解析为 `Seraphina`，嵌入 character book 名为 `Eldoria`，映射出 4 个 World Info entries。
- Phase 4 renderer integration tests 使用 Seraphina character book entries 与 夏瑾 Prompt Manager worldInfo slots。
- `src/index.ts` 计划导出 `character-card` 与 `world-info`。

Self-review:
- 1061 lines, 30833 chars。
- No TODO/TBD/FIXME/placeholder markers。
- `npm run typecheck` passes before Phase 4 implementation。
