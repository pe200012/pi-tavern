# Preset2Agent Phase 3 Plan Path

Phase 3 implementation plan 已写入：

`docs/superpowers/plans/2026-05-18-preset2agent-phase3-inchat-regex.md`

范围：In-Chat + Regex Metadata。

计划任务：
1. Add `src/in-chat.ts` helper and tests for depth insertion + role/order sorting.
2. Integrate optional `historyMessages` into renderer and record `inChatInsertions` trace.
3. Add `src/regex.ts` and regex metadata summaries in trace artifacts.
4. Update public exports and append Phase 3 Implementation Results to design spec.

Self-review:
- 728 lines, 20694 chars.
- No TODO/TBD/placeholder/FIXME markers.
- `npm run typecheck` still passes before Phase 3 implementation.
