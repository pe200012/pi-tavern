# Preset2Agent Phase 4 World Info Activation Trace

Phase 4 已完成并验证。

## Implemented

- `src/character-card.ts`
  - Reads SillyTavern PNG character card metadata from `tEXt` chunks.
  - Supports `chara` and `ccv3`, preferring `ccv3`.
  - Maps embedded character book entries to `WorldInfoEntry[]`.
- `src/world-info.ts`
  - `DEFAULT_WORLD_INFO_SETTINGS`
  - `normalizeWorldInfoSettings`
  - `buildWorldInfoScanBuffer`
  - `matchWorldInfoKey`
  - `matchWorldInfoEntry`
  - `createEmptyWorldInfoTrace`
  - `stableProbabilityRoll`
  - `activateWorldInfo`
  - `routeWorldInfoEntries`
- `src/render.ts`
  - `RenderPromptPlanInput.worldInfo?: WorldInfoInput`
  - Activates World Info before macro rendering.
  - Merges WI dynamic slots and outlets before `renderActiveNodes`.
  - Combines WI @D prompts with Phase 3 in-chat insertion.
  - Records `trace.worldInfo`.
- `src/trace.ts`
  - Adds `worldInfoActivatedCount`, `worldInfoSkippedCount`, `worldInfoUsedTokens`.
  - Adds `TraceArtifact.worldInfo`.
- `src/index.ts`
  - Exports `character-card` and `world-info`.
- Tests:
  - `tests/character-card.test.ts`
  - `tests/world-info.test.ts`
  - `tests/render-world-info.test.ts`
  - updated `tests/trace.test.ts`

## Seraphina fixture

`default_Seraphina.png` is the Phase 4 test character.

Expected fixture facts:
- Card name: `Seraphina`.
- Embedded character book name: `Eldoria`.
- Mapped World Info entries: 4.
- Entry titles: `eldoria`, `shadowfang`, `glade`, `power`.

## Key Semantics

- Scan buffer uses last `settings.scanDepth` messages.
- `scanDepth <= 0` scans no history messages and still includes `extraScanText`.
- `includeNames=true` prefixes user/assistant/system names.
- Plain keys default to case-insensitive matching.
- Slash regex keys are parsed as JavaScript regexes.
- Optional filters support `and-any`, `and-all`, `not-any`, `not-all`.
- Constants are considered before keyword entries.
- Budget priority is constants first, then matched keyword/regex entries, with higher `order` first inside each group.
- Routed content is concatenated by target using `order` ascending and `\n\n` separator.
- Routing supports character-def slots, example slots, Author's Note slots, @D in-chat prompts, and outlets.
- WI outlets are merged before macro rendering, so `{{outlet::Name}}` resolves in the same render pass.

## Verification

Commands run:

```bash
npm run typecheck
npm test
npm run build
npm run preset2agent -- --preset "夏瑾 双鱼座 Beta 0.40.json" --profile 100001 --out .preset2agent/phase4-plan.json --trace-out .preset2agent/phase4-trace.json --latest-user-message "请扩写这一幕。" --char Haruki --user User
```

Results:

- Typecheck passed.
- Test suite passed: 216 tests / 13 files.
- Build passed.
- CLI plan + trace generation passed.
- Marker scan clean.
- Default CLI trace shape without `worldInfo` input:

```json
{
  "activeNodeCount": 32,
  "regexScriptCount": 9,
  "worldInfoActivatedCount": 0,
  "worldInfoSkippedCount": 0,
  "worldInfoUsedTokens": 0
}
```

## Reviews

Each Task 1-4 passed spec compliance review and quality review.

## Commits

- `6502fec0` feat: add character card world info matcher
- `126894bb` feat: activate and route world info entries
- `71faa678` feat: integrate world info activation into renderer
- Phase 4 docs/export/task-state commit follows this memory.
