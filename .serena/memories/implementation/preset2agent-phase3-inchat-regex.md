# Preset2Agent Phase 3 In-Chat + Regex Metadata

Phase 3 已完成并验证。

## Implemented

- `src/in-chat.ts`
  - `createInChatPrompt`
  - `roleSortRank`
  - `insertionIndexForDepth`
  - `insertInChatMessages`
- `src/regex.ts`
  - `summarizeRegexScripts`
- `src/render.ts`
  - `RenderPromptPlanInput.historyMessages?: PromptMessage[]`
  - relative / in-chat message split
  - in-chat insertion via `insertInChatMessages`
  - `trace.inChatInsertions`
  - `trace.regexScripts`
- `src/trace.ts`
  - `regexScriptCount`
  - `enabledRegexScriptCount`
  - `TraceArtifact.regexScripts`
- `src/index.ts`
  - exports `in-chat` and `regex`
- Tests:
  - `tests/in-chat.test.ts`
  - `tests/regex.test.ts`
  - updated `tests/render.test.ts`
  - updated `tests/trace.test.ts`
- Design spec updated:
  - `docs/superpowers/specs/2026-05-18-preset2agent-design.md`

## Key Semantics

- In-chat depth:
  - depth 0 inserts after latest history message.
  - depth 1 inserts before latest history message.
  - depth 2 inserts before second-latest history message.
  - larger depth clamps to the start of history.
- Same-depth sorting:
  - user → assistant → system, then injection order ascending.
- When `historyMessages` is absent or empty, renderer keeps flat in-chat prompt output with empty `inChatInsertions` trace.
- Regex scripts are summarized as metadata only:
  - id/name/enabled/placement/promptOnly/markdownOnly/findRegexLength/replaceStringLength.
  - raw regex bodies stay out of trace artifacts.

## Verification

Commands run:

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/phase3-plan.json --trace-out .preset2agent/phase3-trace.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```

Results:

- Typecheck passed.
- Test suite passed: 128 tests / 10 files.
- Build passed.
- CLI plan + trace generation passed.
- Trace shape:

```json
{
  "activeNodeCount": 32,
  "regexScriptCount": 9,
  "enabledRegexScriptCount": 8,
  "macroEventCount": 34
}
```

## Commits

- `fc2dd0bc` feat: add in-chat insertion helper
- `266c2e98` feat: integrate in-chat history insertion
- `3b1bbd94` feat: trace regex script metadata
- `7be699d5` docs: record phase 3 in-chat regex results

Final `jj status` was clean after Task 4 commit.
