# Phase 5 runtime loop — 2026-05-19

Implemented an executable runtime turn on top of the source-preserving compiler/render path.

Public API/files:
- `src/provider.ts`: `createOpenAICompatibleProvider`, `OpenAICompatibleProviderOptions`. Maps `ProviderRequest` to OpenAI-compatible Chat Completion POST and maps response text/usage back to `ProviderResponse`. Streaming requests produce an explicit adapter error.
- `src/runtime-state.ts`: `applyVariablePatches(state, patches)` immutably applies local/global output patches while preserving outlets.
- `src/runtime.ts`: `runPresetAgentTurn(input)` renders `PromptPlan`, builds `ProviderRequest`, calls `ChatCompletionProvider`, parses output, applies render-time state + output patches, runs validators/critics, and returns `RuntimeTurnResult`.
- `src/run-cli.ts`: one-turn runtime CLI with `--mock-response` or OpenAI-compatible `--endpoint`.
- `src/types.ts`: provider, runtime trace, review hook, and runtime result types.

Behavior:
- Provider request messages derive directly from fixed `PromptPlan.messages`.
- Runtime stateAfter is based on `plan.variablesAfterRender`, then output `{{setvar}}` / `{{setglobalvar}}` patches.
- Validators execute before critics. Per-review exceptions are recorded as failing review trace entries and later reviews continue.
- Runtime trace records provider info, output parse counts, generation trace, and review entries.

Regression coverage:
- Provider adapter tests: POST shape, auth, message/text extraction, usage mapping, non-2xx error, streaming guard.
- Runtime state tests: immutable local/global patch writeback.
- Runtime tests: full turn result, model settings, render-time state persistence, review order, review exception trace, Seraphina runtime providerRequest audit case.
- Runtime CLI tests: mock run, missing endpoint, invalid profile.

Verification:
- `npm run typecheck`: passed.
- `npm test`: 17 files / 236 tests passed.
- `npm run build`: passed.
- `npx tsx .audit/st/generate-preset2agent-audit.ts`: passed.
- `python3 .audit/st/compare-st-preset2agent.py`: native 25/25 and runtime providerRequest 25/25 against captured SillyTavern final POST.

Design/report updates:
- `docs/superpowers/specs/2026-05-18-preset2agent-design.md` appended Phase 5 Implementation Results.
- `docs/superpowers/reports/2026-05-19-sillytavern-generation-audit.md` appended Phase 5 runtime providerRequest results.

Jujutsu changes created in sequence:
- `feat: add chat completion provider adapter`
- `feat: run preset agent turn`
- `feat: add runtime reviews and CLI`
- `test: add runtime audit regression`
- `docs: record phase 5 runtime results`