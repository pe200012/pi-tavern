# SillyTavern generation payload audit — 2026-05-19

Target: `夏瑾 双鱼座 Beta 0.40.json` + `default_Seraphina.png` + user message `We entered Eldoria and found the glade.`

Baseline was the final fake OpenAI `POST /v1/chat/completions` captured from SillyTavern release branch commit `51ad27f` via `.audit/st/fake-openai-server.mjs`, stored at `.audit/st/st-openai-payload.json`.

Result:
- ST final POST messages: 25.
- Current preset2agent native messages: 25.
- Native index exact role+content matches: 8/25.
- After splicing history messages at the `chatHistory` marker: 23/25.
- After applying all identified corrections (history marker placement, WI order/separator, LF normalization): 25/25.

Confirmed matches:
- Preset profile `character_id=100001` active count 32 matches ST.
- Core rendered prompts, macro behavior, first message, latest user message, and model settings match.
- Character card world info activation matches: `eldoria`, `shadowfang`, `glade`, `power` all activated.

Gaps to fix before Phase 5:
1. `src/render.ts` currently appends `historyMessages` after all relative messages. ST inserts chat history at the Prompt Manager `chatHistory` marker. Add an assembler that splits relative messages around the `chatHistory` anchor and inserts `insertInChatMessages(...)` there.
2. `src/world-info.ts` route ordering joins before/after entries ascending by order/input with `\n\n`. ST sorts with `sortFn` then uses `unshift` for before/after/AN/depth buckets and joins `worldInfoBefore/worldInfoAfter` with single `\n`. For equal-order card entries, ST produced `power`, `glade`, `shadowfang`, `eldoria`; preset2agent produced `eldoria`, `shadowfang`, `glade`, `power`.
3. Card-derived prompt payload text should normalize CRLF to LF while preserving raw card text in parsed data/trace. `charDescription` matched ST after CRLF→LF.
4. `GENERATE_AFTER_DATA` is an intermediate dry-run artifact: it had 24 messages and differed from the final POST. Use final provider POST capture as the audit baseline.

Report path: `docs/superpowers/reports/2026-05-19-sillytavern-generation-audit.md`.