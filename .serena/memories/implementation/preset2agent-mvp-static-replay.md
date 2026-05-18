# Preset2Agent MVP Static Replay Implementation

Status: completed.

Implemented MVP: static preset replay for `夏瑾 双鱼座 Beta 0.40.json`, producing `PromptPlan + Trace`.

## Implemented files

- `package.json`, `tsconfig.json`, `vitest.config.ts`
- `AGENTS.md`
- `.gitignore`
- `src/types.ts`
- `src/parser.ts`
- `src/profile.ts`
- `src/macro.ts`
- `src/render.ts`
- `src/budget.ts`
- `src/cli.ts`
- `src/index.ts`
- `tests/parser.test.ts`
- `tests/profile.test.ts`
- `tests/macro.test.ts`
- `tests/render.test.ts`
- `tests/budget.test.ts`
- `tests/cli.test.ts`
- `tests/fixtures.ts`
- `docs/superpowers/specs/2026-05-18-preset2agent-design.md`
- `docs/superpowers/plans/2026-05-18-preset2agent-mvp-static-replay.md`

## Key behavior

- `parsePreset` preserves raw source prompts and hooks.
- `PromptRegistry.all` preserves all raw prompts including duplicate identifiers.
- Duplicate identifier diagnostic detects 双人成行 `fc3e1e9f-5f14-49fd-9380-8ac3827f6462` at source indexes `[208, 230]`.
- `selectPromptOrderProfile` selects requested profile or richest non-default profile.
- Active counts for profile 100001:
  - 夏瑾: 32 active, 0 in-chat
  - Hana: 77 active, 0 in-chat
  - 双人成行: 76 active, 1 in-chat
- Macro renderer supports setvar/getvar/random/trim/comment/template/outlet/unknown.
- PromptPlan renderer outputs messages, activeNodes, dynamicSlots, variablesAfterRender, budget, trace.
- CLI exports PromptPlan JSON via `npm run preset2agent -- --preset ...`.

## Verification

Latest verification passed:

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/xiajin-plan.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```

Results:
- Typecheck: passed
- Tests: 81 passed across 6 files
- Build: passed
- CLI plan shape:
  - profileId: 100001
  - activeNodes: 32
  - messages: 21
  - macroEventsAtLeast11: true
  - wordsCloud: `不少于1000`

## Follow-up notes

- `dist/` and `.preset2agent/` are ignored.
- Large fixture `双人成行 V6.1—向斜阳.json` is trackable via repo config `snapshot.max-new-file-size = 1375473`.
- Final code review approved; only minor informational notes remain.
