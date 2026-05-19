# SillyTavern Generation Payload Audit — 2026-05-19

## Background

We paused before Phase 5 to compare `preset2agent` against a real SillyTavern Chat Completion request.

Audit target:

- Preset: `夏瑾 双鱼座 Beta 0.40.json`
- Character card: `default_Seraphina.png`
- User message: `We entered Eldoria and found the glade.`
- SillyTavern clone: `.external/SillyTavern`, release branch commit `51ad27f`
- SillyTavern server: `http://127.0.0.1:8010/`
- Fake OpenAI endpoint: `http://127.0.0.1:8020/v1`

The fake endpoint captured the final `POST /v1/chat/completions` body. That POST body is the audit baseline.

## Evidence files

Generated audit artifacts:

- `.audit/st/st-openai-payload.json` — final SillyTavern OpenAI-compatible request body
- `.audit/st/st-browser-generation-result.json` — Playwright browser run and `GENERATE_AFTER_DATA` capture
- `.audit/st/preset2agent-native-plan.json` — current `preset2agent` plan with history messages supplied
- `.audit/st/preset2agent-native-trace.json` — current `preset2agent` trace
- `.audit/st/comparison-diagnostics.json` — structured comparison output
- `.audit/st/compare-st-preset2agent.py` — comparison script
- `.audit/st/generate-preset2agent-audit.ts` — project-side audit generator

## Result snapshot

| Item | SillyTavern final POST | preset2agent current | Notes |
| --- | ---: | ---: | --- |
| Chat Completion messages | 25 | 25 | Same count in native comparison |
| Active preset nodes | 32 active prompts | 32 active nodes | Profile selection matches `character_id=100001` |
| Exact messages by native index | baseline | 8 / 25 | Main order gap comes from chat history placement |
| Exact messages after splicing history at `chatHistory` marker | baseline | 23 / 25 | Remaining gaps are World Info ordering/separators and CRLF normalization |
| Exact messages after applying all identified payload corrections | baseline | 25 / 25 | Corrections: chat history marker placement, WI route ordering/separator, LF normalization |

Model request fields captured from ST:

```json
{
  "model": "audit-model",
  "temperature": 1,
  "max_tokens": 32000,
  "stream": false,
  "presence_penalty": 0,
  "frequency_penalty": 0,
  "top_p": 1
}
```

`preset2agent` parses the preset model settings consistently for `temperature=1`, `top_p=1`, `maxOutputTokens=32000`, and `maxContextTokens=2000000`.

## Confirmed matches

- Preset import and profile selection match ST: `140` prompts, active profile `100001`, `32/57` enabled.
- The core relative prompts around system setup, pseudo dialogue, writing guidance, core guidance, output template, and final pseudo user message match byte-for-byte after macro rendering.
- `{{setvar}}`, `{{getvar}}`, and `{{trim}}` behavior matches the captured ST payload for this preset.
- Character card parsing reads `Seraphina` and character book entries `eldoria`, `shadowfang`, `glade`, `power`.
- World Info activation selected the same four entries as ST for this input.
- Character first message and latest user message content match ST.

## Gaps

### 1. Chat history placement

Current `renderPromptPlan` appends `historyMessages` after all relative prompt messages:

```ts
const messages = [...relativeMessages, ...inChatResult.messages];
```

SillyTavern places chat history at the `chatHistory` marker in the Prompt Manager order. In this audit, the real POST places:

1. `</相关资料>\n\n<互动历史>`
2. assistant first message
3. latest user message
4. `\n</互动历史>`
5. `<核心指导>` and later relative prompts

Impact: native index comparison drops to `8/25` exact matches even though most content is correct.

Recommended fix:

- Treat `chatHistory` as an anchor node during assembly.
- Split relative messages into `beforeHistory`, `historyAnchor`, `afterHistory`.
- Insert the result of `insertInChatMessages(historyMessages, combinedInChatPrompts)` at the `chatHistory` anchor.
- Preserve empty `chatHistory` node in `activeNodes` and trace while omitting the empty marker message from final payload.

### 2. World Info routing order and separator

SillyTavern output for `worldInfoBefore` in the final POST is:

1. `power`
2. `glade`
3. `shadowfang`
4. `eldoria`

Current `preset2agent` output is:

1. `eldoria`
2. `shadowfang`
3. `glade`
4. `power`

All four card entries use `insertion_order=100`. SillyTavern code sorts activated entries with its `sortFn`, then uses `unshift` for `before`, `after`, Author's Note, and depth buckets. This reverses same-order character-book insertion order for before-character definitions. SillyTavern joins `worldInfoBefore` entries with a single `\n`; current code joins routed entries with `\n\n`.

Impact: the World Info message length differs (`4117` in ST vs `4120` in current output) and entry order differs.

Recommended fix:

- Mirror ST route construction per position:
  - `before` / `after` / Author's Note buckets: iterate ST-sorted entries and `unshift` content.
  - `atDepth`: group by depth + role and `unshift` content within each group.
  - `outlet`: append in ST route order.
- Use a single `\n` separator for `worldInfoBefore` and `worldInfoAfter`.
- Keep routing trace order explicit, because prompt order and activation order can differ.

### 3. Character card newline normalization in final payload

The `charDescription` content matches ST after replacing CRLF with LF. Current `preset2agent` preserves `\r\n` from the PNG card text in the rendered payload.

Impact: content length differs (`2838` in ST vs `2845` current) while semantic content is identical.

Recommended fix:

- Preserve raw card text in parsed card data and trace.
- Normalize line endings to LF in the ST-compatible payload renderer.
- Record both raw length and payload length in trace when normalization changes text.

### 4. ST instrumentation caveat

`GENERATE_AFTER_DATA` emitted a dry-run prompt with `24` messages. The final fake OpenAI POST contains `25` messages and includes the latest user message. The dry-run event also showed a World Info ordering difference between `glade` and `power` compared with the final POST.

Audit baseline choice:

- Use the final OpenAI-compatible POST body for correctness checks.
- Keep `GENERATE_AFTER_DATA` as a diagnostic artifact for intermediate prompt construction.

## Phase 5 implications

Before building the runtime loop, implement a payload-equivalence pass:

1. Add a ST-compatible message assembler that places chat history at the Prompt Manager `chatHistory` marker.
2. Update World Info route ordering and separators to match ST.
3. Add payload-time LF normalization for card-derived dynamic slots.
4. Add a regression fixture using this exact audit case and assert `25/25` message role+content equality against `.audit/st/st-openai-payload.json` or a curated fixture derived from it.

These changes are small and should precede provider/runtime work, because Phase 5 should execute the same prompt payload ST would send.

## Implementation results

Implemented immediately after the audit:

- `src/render.ts` now inserts `historyMessages` at the Prompt Manager `chatHistory` anchor when history exists.
- `src/world-info.ts` now mirrors ST route construction for World Info buckets: ST sort order, prepend-style route order, single-newline slot joins.
- `src/render.ts` now normalizes provider payload message line endings to LF while keeping `plan.dynamicSlots` raw.
- `.audit/st/compare-st-preset2agent.py` now compares the native fixed plan directly against the final ST POST.

Regression tests added:

- `tests/render.test.ts`: chat history anchor placement, no-anchor fallback, anchor + in-chat insertion, dynamic slot payload LF normalization with raw `dynamicSlots` preservation.
- `tests/render-world-info.test.ts`: ST World Info before-character route order and single-newline separators.
- `tests/world-info.test.ts`: ST outlet ordering, same-order outlet ties, same-order in-chat prepend bucket behavior.

Post-fix audit result:

```text
st: 25
preset2agentNative: 25
exactRoleContentByIndex: 25/25
allRoleContentEqual: true
```

Verification:

- `npm test`: 13 files / 222 tests passed.
- `npm run typecheck`: passed.
- `npm run build`: passed.

## Phase 5 runtime providerRequest results — 2026-05-19

After implementing the Phase 5 runtime loop (`src/runtime.ts`, `src/provider.ts`, `src/runtime-state.ts`, `src/run-cli.ts`), the runtime audit was run against the same Seraphina audit case to verify that `runPresetAgentTurn` sends the same messages to the provider adapter that ST sends to its endpoint.

Audit comparison extended via `.audit/st/compare-st-preset2agent.py`:

```text
st: 25
preset2agentNative: 25
preset2agentRuntime: 25
exactRoleContentByIndex 25/25
allRoleContentEqual True
exactRuntimeRoleContentByIndex 25/25
allRuntimeRoleContentEqual True
```

The runtime audit generator (`.audit/st/generate-preset2agent-audit.ts`) uses an `audit-provider` that captures `providerRequest.messages` into `preset2agent-runtime-result.json`. The comparison script then compares these capture messages against the ST baseline by role+content.

Runtime audit fixture shape:

```json
{
  "plan.messages": 25,
  "providerRequest.messages": 25,
  "providerRequest.model": "audit-model",
  "trace.provider.name": "audit-provider",
  "trace.provider.messageCount": 25,
  "trace.output.textLength": 19,
  "trace.output.statusBlockCount": 0,
  "trace.output.variablePatchCount": 0
}
```

The runtime `providerRequest.messages` match the ST final POST body exactly — same messages, same roles, same content, same order. This confirms that the Phase 5 runtime loop sends the byte-identical prompt payload ST would send, with the full model settings and metadata in the request envelope.

Full Phase 5 verification:

| Command | Result |
|---|---|
| `npm run typecheck` | passed (0 errors) |
| `npm test` | 17 files / 236 tests passed |
| `npm run build` | passed |
| audit compare: native | 25/25 exact |
| audit compare: runtime | 25/25 exact |
