# ST payload equivalence fixes — 2026-05-19

Implemented audit fixes from `audit/sillytavern-generation-payload-2026-05-19`.

Changes:
- `src/render.ts`: final message assembly now inserts `historyMessages` at the Prompt Manager `chatHistory` anchor when history exists. Without an anchor, history appends after relative prompts to preserve fallback behavior.
- `src/render.ts`: `PromptPlan.messages` content is normalized to LF via `normalizePayloadLineEndings`; input `plan.dynamicSlots` remains raw, so card/source text preservation remains available outside provider payload. History and in-chat prompt payload messages are normalized too.
- `src/world-info.ts`: `routeWorldInfoEntries` mirrors SillyTavern route construction: sort by insertion order descending with stable input ties; before/after/examples/author/depth-style buckets use prepend semantics; outlet buckets keep sorted iteration order. Routed strings now use single `\n` joins.
- `.audit/st/compare-st-preset2agent.py`: compares native fixed plan directly against final ST fake OpenAI POST.

Regression coverage:
- `tests/render.test.ts`: chatHistory anchor, no-anchor fallback, anchor + in-chat insertion, dynamic slot LF payload normalization with raw dynamicSlots preservation.
- `tests/render-world-info.test.ts`: before-character ST route order and single-newline separators.
- `tests/world-info.test.ts`: outlet order, same-order outlet ties, same-order in-chat prepend bucket.

Verification:
- `npm test`: 13 files / 222 tests passed.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- Audit compare: ST 25 messages vs preset2agent 25 messages; exact role+content 25/25.

Reviewer result: no Critical or Important findings; minor test coverage suggestions addressed with additional tests.