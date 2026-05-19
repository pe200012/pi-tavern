# Preset2Agent Project Instructions

## Source Preset Preservation

Preset2Agent is a compiler and runtime emulator for SillyTavern presets. The compiler phase preserves source preset structure and raw module content in the IR, PromptPlan, and trace.

Rules for parser, IR, renderer, trace, runtime, and extension work:

1. Treat `prompts[]` as the prompt registry and `prompt_order[].order` as the effective layout and enabled-state source.
2. Preserve active and inactive source modules in parsed data.
3. Preserve source prompt content during parsing and PromptPlan export.
4. Record module classifications as metadata; classification must preserve compiler output.
5. Represent environment-specific model-call behavior through explicit runtime adapters, outside the source-preserving compiler path.
6. Keep trace output complete enough to replay active prompts, macro effects, prompt ordering, dynamic slots, budget decisions, World Info activation, output parsing, and provider requests.
7. Preserve raw preset content, including jailbreak, safety, or style-control text. Use `RawContentPolicy` semantics and source-preserving trace metadata.

The current validated baseline is static preset replay plus runtime execution for `夏瑾 双鱼座 Beta 0.40.json` with `default_Seraphina.png`, producing ST-compatible `PromptPlan`, `Trace`, and `RuntimeTurnResult` artifacts.

## Using the Pi Extension Story Loop

The project-local Pi extension lives at `.pi/extensions/preset2agent/`. It exposes the audited runtime loop to Pi agents through these tools:

- `preset2agent_generate_story`
- `preset2agent_get_story_state`
- `preset2agent_reset_story_state`
- command `/preset2agent-state`

Default assets and output behavior are configured in `.pi/extensions/preset2agent/config.json`:

- preset: `夏瑾 双鱼座 Beta 0.40.json`
- card: `default_Seraphina.png`
- profile: `100001`
- user name: `User`
- character name: `Seraphina`
- provider: current Pi model
- default return mode: `story`
- persisted story state: enabled

### When to Call the Loop

Use `preset2agent_generate_story` whenever the user asks this project to continue, replay, inspect, or generate story text through a SillyTavern preset. Pass the next user action or narrative input as `nextUserMessage`.

Prefer the loop over hand-writing a single large prompt because the loop runs the project compiler/runtime path:

1. Parse preset.
2. Select `prompt_order` profile.
3. Render macros and variables.
4. Build dynamic slots from the character card.
5. Insert chat history at the `chatHistory` marker.
6. Activate World Info.
7. Apply in-chat injections and budget decisions.
8. Call the selected provider.
9. Parse output status blocks, action options, and variable patches.
10. Persist updated history and variables into branch-local Pi state.

### Standard Tool Calls

Generate the next story turn with defaults:

```json
{
  "nextUserMessage": "我推开门走进森林。"
}
```

Inspect the prompt plan without calling a provider:

```json
{
  "nextUserMessage": "测试继续。",
  "returnMode": "plan",
  "persistState": false
}
```

Get current story state:

```json
{
  "includeHistory": false,
  "includeVariables": false,
  "includeLastTrace": true
}
```

Reset current story state:

```json
{
  "confirm": "reset"
}
```

### Return Modes

- `story`: returns generated story text and terminates the Pi turn. This is the default.
- `details`: returns story text plus serialized runtime details in tool output.
- `plan`: returns serialized `PromptPlan`, provider request preview, and trace summary in tool output; it skips provider execution and state persistence unless explicitly changed by future code.

Use `returnMode='plan'` before story-mode calls when validating a preset/card/profile combination or debugging prompt assembly.

### Provider Selection

Default provider mode uses the current Pi model from `ctx.model`.

Use a named Pi model:

```json
{
  "nextUserMessage": "继续。",
  "provider": {
    "mode": "piModel",
    "provider": "google",
    "model": "gemini-2.5-pro"
  }
}
```

Use an OpenAI-compatible endpoint:

```json
{
  "nextUserMessage": "继续。",
  "provider": {
    "mode": "openaiCompatible",
    "endpoint": "http://127.0.0.1:8000/v1/chat/completions",
    "model": "local-model",
    "apiKeyEnv": "OPENAI_API_KEY"
  }
}
```

Prefer `apiKeyEnv` for persisted calls. Use `apiKey` only for short-lived local smoke tests.

### State Rules

- The extension persists branch-local story state by default.
- Persisted state contains effective history messages, macro variables, and the latest trace summary.
- Branch-local persisted entries take precedence over in-memory fallback.
- Passing `historyMessages` creates a fresh replay boundary and uses the provided history instead of persisted history.
- Passing `variables` overrides the variables used for that turn.
- Use `resetState: true` for one generate call that starts fresh.
- Use `preset2agent_reset_story_state` for a persisted reset.

### Runtime Input Rules

- Keep `nextUserMessage` as the user/action message for the next turn.
- Keep `historyMessages` in chronological order when supplying explicit history.
- Use roles `system`, `user`, or `assistant` for explicit history.
- Preserve line breaks and source text; the runtime normalizes provider payload line endings where required for ST parity.
- Character-card first message is inserted into effective history for the first turn when no explicit history exists.
- World Info scan includes the current turn, effective history, and optional `worldInfoScanText`.

### Validation Commands

Run these after extension or runtime changes:

```bash
npm run typecheck
npm test
npm run build
npx vitest run tests/pi-extension --reporter=dot
npx tsx -e "import('./.pi/extensions/preset2agent/index.ts').then(() => console.log('extension import ok'))"
```

Real Pi smoke tests:

```bash
pi --no-session --mode json --no-builtin-tools --tools preset2agent_get_story_state -p "Call the preset2agent_get_story_state tool with includeHistory=false and includeLastTrace=true, then report the result."
```

```bash
pi --no-session --mode json --no-builtin-tools --tools preset2agent_generate_story -p "Call preset2agent_generate_story with nextUserMessage='测试继续。', returnMode='plan', persistState=false. Then answer only with the planSummary messageCount and activeNodeCount."
```

Known healthy smoke output for the default config:

```json
{
  "messageCount": 25,
  "activeNodeCount": 32,
  "worldInfoActivatedCount": 3,
  "regexScriptCount": 9
}
```

## CLI Usage

Export a static PromptPlan and trace:

```bash
npm run preset2agent -- \
  --preset "夏瑾 双鱼座 Beta 0.40.json" \
  --profile 100001 \
  --out .tmp/plan.json \
  --trace-out .tmp/trace.json \
  --latest-user-message "测试继续。" \
  --user User \
  --char Seraphina
```

Run one runtime turn with a mock provider response:

```bash
npm run preset2agent:run -- \
  --preset "夏瑾 双鱼座 Beta 0.40.json" \
  --profile 100001 \
  --model audit-model \
  --mock-response "测试输出 {{setvar::mood::calm}}" \
  --out .tmp/runtime.json \
  --latest-user-message "测试继续。"
```

Run one runtime turn through an OpenAI-compatible endpoint:

```bash
npm run preset2agent:run -- \
  --preset "夏瑾 双鱼座 Beta 0.40.json" \
  --profile 100001 \
  --model your-model \
  --endpoint "http://127.0.0.1:8000/v1/chat/completions" \
  --api-key "$OPENAI_API_KEY" \
  --out .tmp/runtime.json \
  --latest-user-message "测试继续。"
```
