# Phase 5 runtime loop implementation plan

Plan saved at `docs/superpowers/plans/2026-05-19-preset2agent-phase5-agent-runtime-loop.md`.

Scope:
- Provider contracts and OpenAI-compatible adapter.
- Runtime state writeback for output variable patches.
- `runPresetAgentTurn` orchestration: render PromptPlan, build provider request, call provider, parse output, apply patches, emit runtime trace.
- Runtime validators and critics with trace entries.
- Runtime CLI for mock or OpenAI-compatible endpoint execution.
- ST audit regression verifying runtime provider request messages preserve 25/25 equality against captured SillyTavern POST.

Implementation requires user approval before coding. Recommended execution mode: subagent-driven development with review after each task.