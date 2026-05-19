# Preset2Agent Pi Extension Design — 2026-05-19

## Background

Phase 5 added an executable `preset2agent` runtime loop:

- `runPresetAgentTurn` renders a SillyTavern-compatible `PromptPlan`, calls a `ChatCompletionProvider`, parses output, applies variable patches, and returns a `RuntimeTurnResult`.
- The Seraphina audit case matches SillyTavern's final OpenAI-compatible POST at both native plan and runtime provider-request layers: `25/25` role+content equality.
- Pi extensions can register custom tools with `pi.registerTool()`. Tool execution receives `ExtensionContext`, including `ctx.model`, `ctx.modelRegistry`, `ctx.sessionManager`, `ctx.ui`, and `ctx.signal`.
- Pi extension examples use `complete()` from `@earendil-works/pi-ai` with `ctx.modelRegistry.getApiKeyAndHeaders(ctx.model)` to call the current Pi model from tools or commands.

## Problem

The user wants a Pi extension that exposes `preset2agent` as LLM-callable tools. In a normal Pi session, the user tells the main agent the next story step; the main agent invokes the extension tool; the tool runs the `preset2agent` agent loop and returns the story.

The extension must make story generation easy in Pi while preserving the audited SillyTavern prompt behavior:

- Use project-local extension auto-discovery.
- Use config defaults for preset, character card, profile, names, and provider.
- Support default generation through the current Pi model.
- Support explicit provider overrides from the main agent.
- Persist story history and runtime state across tool calls.
- Allow argument overrides for replay and debugging.
- Return enough trace data for the main agent to inspect prompt behavior.

## Questions and Answers

### Q1. Where should the extension live?

Answer: Project-local extension at `.pi/extensions/preset2agent/`. This keeps the tool scoped to this project and allows direct imports from `src/`.

### Q2. Who generates the story text?

Answer: The extension tool directly calls a provider and returns the generated story. The main agent may pass a specific provider. If it omits provider settings, the tool uses the current Pi model from `ctx.model`.

### Q3. Who maintains story history and variables?

Answer: Hybrid state. The extension maintains default session state across calls. Tool arguments can override history and state for replay, tests, and debugging.

### Q4. How are default assets configured?

Answer: `.pi/extensions/preset2agent/config.json` stores defaults such as `presetPath`, `cardPath`, `profile`, `userName`, `charName`, and provider defaults. Tool arguments can override each field.

### Q5. How should the tool present output?

Answer: Hybrid output mode. Default mode returns the story as the visible tool result and uses `terminate: true`. `returnMode` can switch to `details` or `plan` for debugging.

### Q6. Which provider override shapes are supported?

Answer: The tool supports three provider modes:

- `currentPiModel`: use `ctx.model` and `ctx.modelRegistry`.
- `piModel`: use a specified Pi provider/model id and `ctx.modelRegistry`.
- `openaiCompatible`: call an explicit OpenAI-compatible endpoint with `endpoint`, `apiKeyEnv` or `apiKey`, and `model`.

## Design

### Architecture

```mermaid
flowchart TD
  User[User tells main agent next story step] --> MainAgent[Pi main agent]
  MainAgent --> Tool[preset2agent_generate_story tool]
  Tool --> Config[config.json + tool overrides]
  Tool --> State[extension session state]
  Tool --> Runtime[runPresetAgentTurn]
  Runtime --> Plan[ST-compatible PromptPlan]
  Runtime --> Provider{Provider mode}
  Provider --> CurrentPi[current Pi model via pi-ai complete]
  Provider --> PiModel[specified Pi model via modelRegistry]
  Provider --> OpenAI[OpenAI-compatible endpoint]
  Runtime --> Output[Output parser + variable patch writeback]
  Output --> State
  Output --> ToolResult[Story + trace summary + details]
```

The extension wraps the existing runtime instead of adding a parallel prompt path. `PromptPlan.messages` remains the provider payload source of truth.

### Files

| Path | Purpose |
| --- | --- |
| `.pi/extensions/preset2agent/index.ts` | Pi extension entry point; registers tools and commands. |
| `.pi/extensions/preset2agent/config.json` | Project-local defaults for preset, card, profile, names, model, and output. |
| `.pi/extensions/preset2agent/types.ts` | Extension-only argument and state types. |
| `.pi/extensions/preset2agent/state.ts` | State load/save helpers using session entries and tool result details. |
| `.pi/extensions/preset2agent/providers.ts` | Provider adapters from Pi model context and OpenAI-compatible endpoint into `ChatCompletionProvider`. |
| `.pi/extensions/preset2agent/card.ts` | Character card slot/history helpers for default card-driven generation. |
| `tests/pi-extension/*.test.ts` | Unit tests for config resolution, provider mapping, state reducers, and tool parameter behavior. |

### Config schema

```ts
export type Preset2AgentExtensionConfig = {
  presetPath: string;
  cardPath?: string;
  profile?: number;
  userName: string;
  charName: string;
  defaultModel?: string;
  defaultProvider?:
    | { mode: 'currentPiModel' }
    | { mode: 'piModel'; provider: string; model: string }
    | {
        mode: 'openaiCompatible';
        endpoint: string;
        model: string;
        apiKeyEnv?: string;
        apiKey?: string;
      };
  output: {
    returnMode: 'story' | 'details' | 'plan';
    includeTraceSummary: boolean;
    persistState: boolean;
  };
};
```

Initial `config.json`:

```json
{
  "presetPath": "夏瑾 双鱼座 Beta 0.40.json",
  "cardPath": "default_Seraphina.png",
  "profile": 100001,
  "userName": "User",
  "charName": "Seraphina",
  "defaultProvider": { "mode": "currentPiModel" },
  "output": {
    "returnMode": "story",
    "includeTraceSummary": true,
    "persistState": true
  }
}
```

### Tool: `preset2agent_generate_story`

Purpose: Generate the next story response through the audited `preset2agent` runtime.

Parameter type:

```ts
export type GenerateStoryParams = {
  nextUserMessage: string;
  presetPath?: string;
  cardPath?: string;
  profile?: number;
  userName?: string;
  charName?: string;
  provider?:
    | { mode: 'currentPiModel' }
    | { mode: 'piModel'; provider: string; model: string }
    | {
        mode: 'openaiCompatible';
        endpoint: string;
        model: string;
        apiKeyEnv?: string;
        apiKey?: string;
      };
  returnMode?: 'story' | 'details' | 'plan';
  persistState?: boolean;
  resetState?: boolean;
  historyMessages?: Array<{
    role: 'system' | 'user' | 'assistant';
    content: string;
  }>;
  variables?: {
    local?: Record<string, string>;
    global?: Record<string, string>;
    outlets?: Record<string, string>;
  };
  worldInfoScanText?: string[];
};
```

Validation rules:

- `nextUserMessage` must contain at least one non-whitespace character.
- `profile` must be a finite integer.
- `presetPath` and `cardPath` resolve relative to `ctx.cwd`.
- `openaiCompatible.endpoint` must be an absolute HTTP(S) URL.
- `apiKeyEnv` reads from `process.env`; `apiKey` is accepted for local workflows and omitted from result details.
- `historyMessages` entries normalize line endings to LF before runtime input.
- `returnMode='plan'` skips the provider call and returns `PromptPlan` plus trace summary.

Execution flow:

1. Resolve config and tool overrides.
2. Load preset JSON and select profile.
3. If `cardPath` exists, read PNG metadata, fill dynamic slots, build first-message history, and convert embedded character book entries to World Info entries.
4. Load extension story state unless `resetState` is true or explicit `historyMessages` is provided.
5. Append `nextUserMessage` to history.
6. Create provider:
   - `currentPiModel`: use `ctx.model`, `ctx.modelRegistry.getApiKeyAndHeaders(ctx.model)`, and `complete()` from `@earendil-works/pi-ai`.
   - `piModel`: resolve `ctx.modelRegistry.find(provider, model)` and call `complete()`.
   - `openaiCompatible`: use `createOpenAICompatibleProvider()` from `src/provider.ts`.
7. Run `runPresetAgentTurn()`.
8. Persist state when `persistState` is true:
   - history gains the new user message and assistant story text.
   - variables update from `RuntimeTurnResult.stateAfter`.
   - last trace summary is stored in details.
9. Return according to `returnMode`.

Tool result details:

```ts
export type GenerateStoryDetails = {
  story?: string;
  returnMode: 'story' | 'details' | 'plan';
  stateId: string;
  presetPath: string;
  cardPath?: string;
  profile?: number;
  provider: {
    mode: 'currentPiModel' | 'piModel' | 'openaiCompatible';
    model: string;
  };
  planSummary: {
    messageCount: number;
    activeNodeCount: number;
    worldInfoActivatedCount: number;
    regexScriptCount: number;
  };
  outputSummary: {
    textLength: number;
    statusBlockCount: number;
    actionOptionCount: number;
    variablePatchCount: number;
  };
  runtimeResult?: RuntimeTurnResult;
};
```

Default visible content in `story` mode:

```txt
<model story text>

---
Trace: 25 messages · 32 active prompts · 4 world info entries · 1 variable patch
```

The tool returns `terminate: true` for `returnMode='story'`. This lets the tool result be the final visible story output for the current Pi turn.

### Tool: `preset2agent_get_story_state`

Purpose: Return persisted story state summary for inspection.

Parameters:

```ts
export type GetStoryStateParams = {
  includeHistory?: boolean;
  includeVariables?: boolean;
  includeLastTrace?: boolean;
};
```

Result includes `historyLength`, `lastUserMessage`, `lastAssistantLength`, selected preset/card/profile, variables if requested, and last trace summary if requested.

### Tool: `preset2agent_reset_story_state`

Purpose: Clear extension-maintained story state.

Parameters:

```ts
export type ResetStoryStateParams = {
  confirm: 'reset';
};
```

Validation: `confirm` must equal `reset`. The tool appends a reset marker to session state and returns the cleared state summary.

### State model

```ts
export type StoryRuntimeState = {
  version: 1;
  stateId: string;
  presetPath: string;
  cardPath?: string;
  profile?: number;
  userName: string;
  charName: string;
  historyMessages: Array<{
    role: 'system' | 'user' | 'assistant';
    content: string;
  }>;
  variables: {
    local: Record<string, string>;
    global: Record<string, string>;
    outlets: Record<string, string>;
  };
  lastTraceSummary?: GenerateStoryDetails['planSummary'] & GenerateStoryDetails['outputSummary'];
  updatedAt: string;
};
```

Persistence strategy:

- Store the latest full state in `details` of `preset2agent_generate_story` tool results.
- Reconstruct branch-local state on `session_start` by scanning current branch tool results for this extension.
- Also append compact state entries via `pi.appendEntry('preset2agent-story-state', state)` after successful generation. This improves reload recovery.
- Branch behavior follows Pi session history: navigating to an older branch reconstructs the state from that branch's tool results.

### Provider adapters

#### Current Pi model provider

```ts
export function createPiModelProvider(input: {
  model: Model;
  modelRegistry: ExtensionContext['modelRegistry'];
  signal?: AbortSignal;
}): ChatCompletionProvider;
```

Mapping:

- `ProviderRequest.messages` becomes pi-ai messages with text content.
- `ProviderRequest.metadata` is excluded from provider payload.
- `ProviderResponse.text` concatenates text content from `complete()` response.
- `ProviderResponse.raw` stores stop reason and content block metadata.
- If `complete()` returns `stopReason === 'aborted'`, the provider throws `Preset2Agent generation aborted`.

#### OpenAI-compatible provider

Uses existing `createOpenAICompatibleProvider()`.

### Commands

The extension registers one command:

```txt
/preset2agent-state
```

Behavior: shows current state summary in UI via `ctx.ui.notify()` and prints detailed state into the tool/message result only when invoked by a tool. This command is optional for interactive inspection; the main workflow uses tools.

### Error handling

- Missing config: use built-in defaults and notify once in UI.
- Missing current model in `currentPiModel`: throw `No Pi model selected for preset2agent generation`.
- Missing API key: throw the exact `ctx.modelRegistry.getApiKeyAndHeaders()` error or `No API key for <provider>/<model>`.
- Invalid preset/card path: throw with resolved path.
- Provider failure: propagate provider error and include trace up to provider request when available.
- Output parser errors: return raw story text and an empty parse result only if parser throws. Current parser is total for string input.

### Testing

Unit tests:

- Config loading and override precedence.
- Provider mode resolution for current Pi model, specified Pi model, and OpenAI-compatible endpoint.
- State reconstruction from tool result details.
- `generate_story` parameter validation.
- `returnMode='plan'` skips provider call.
- `returnMode='story'` returns `terminate: true`.

Integration tests:

- Generate with mock Pi provider and Seraphina fixture.
- Generate twice and verify history/state persistence.
- Reset state and verify history clears.
- OpenAI-compatible endpoint mode with local fake server.

Manual verification:

```bash
pi /mnt/data/Document/Development/CodeCollection/Typescript/preset2tavern
/reload
```

Then ask the main agent:

```txt
Use preset2agent_generate_story to continue: We entered Eldoria and found the glade.
```

Expected: tool output contains a generated story and trace summary.

## Implementation Plan

1. Create `.pi/extensions/preset2agent/config.json` with project defaults.
2. Create extension type definitions and config loader.
3. Create state reconstruction and persistence helpers.
4. Create Pi model provider adapter around `complete()` from `@earendil-works/pi-ai`.
5. Create card/preset input builder for `runPresetAgentTurn`.
6. Register `preset2agent_generate_story` with TypeBox schema, prompt snippet, and prompt guidelines.
7. Register `preset2agent_get_story_state` and `preset2agent_reset_story_state`.
8. Add tests for config, state, providers, and tool execution.
9. Run `npm run typecheck`, `npm test`, `npm run build`, and a manual `/reload` smoke test.

## Examples

### Main agent default use

User:

```txt
Continue the scene: We entered Eldoria and found the glade.
```

Main agent tool call:

```json
{
  "nextUserMessage": "We entered Eldoria and found the glade."
}
```

### Override to a specific Pi model

```json
{
  "nextUserMessage": "Seraphina studies the ancient gate.",
  "provider": {
    "mode": "piModel",
    "provider": "anthropic",
    "model": "claude-sonnet-4-5"
  }
}
```

### Debug PromptPlan only

```json
{
  "nextUserMessage": "Show the prompt assembly for this turn.",
  "returnMode": "plan",
  "persistState": false
}
```

## Trade-offs

### Recommended design: project-local full extension

Benefits:

- Directly imports current project runtime.
- Keeps the first implementation small and testable.
- Supports normal story use plus debugging and replay.
- Uses Pi's current model by default, so the tool follows the active session model.

Costs:

- Project-local scope limits reuse across other repos.
- State persistence needs branch-aware reconstruction tests.
- Current Pi model provider needs careful mapping from `ProviderRequest` to `complete()`.

### Alternative: global extension

Benefits:

- One install works across projects.
- Good long-term packaging target.

Costs:

- Requires robust path configuration and version compatibility checks.
- Harder to test while `preset2agent` API is still evolving.

### Alternative: PromptPlan-only tool

Benefits:

- Smallest tool surface.
- Main agent remains the writer.

Costs:

- Weakens the audited runtime loop.
- Makes output parsing and variable writeback depend on main-agent behavior.

## Acceptance Criteria

- `/reload` loads the project-local extension without errors.
- `preset2agent_generate_story` appears in the active tool list with a clear prompt snippet.
- Calling `preset2agent_generate_story` with only `nextUserMessage` generates story text using configured defaults and the current Pi model.
- Calling with `provider.mode='openaiCompatible'` sends the same ST-compatible messages through the explicit endpoint.
- Calling twice persists history and variables between calls.
- `preset2agent_reset_story_state` clears persisted history and variables after `confirm='reset'`.
- `returnMode='plan'` returns plan and trace details without calling a provider.
- Tests cover config override, provider mapping, state persistence, reset, and return modes.
- Final verification passes: `npm run typecheck`, `npm test`, `npm run build`.

## Implementation Results — 2026-05-19

Implemented project-local Pi extension files:

- `.pi/extensions/preset2agent/config.json`
- `.pi/extensions/preset2agent/types.ts`
- `.pi/extensions/preset2agent/config.ts`
- `.pi/extensions/preset2agent/state.ts`
- `.pi/extensions/preset2agent/providers.ts`
- `.pi/extensions/preset2agent/card.ts`
- `.pi/extensions/preset2agent/generate.ts`
- `.pi/extensions/preset2agent/index.ts`
- `.pi/extensions/preset2agent/pi-types.d.ts`

Tools:

- `preset2agent_generate_story`
- `preset2agent_get_story_state`
- `preset2agent_reset_story_state`

Verification:

- `npx vitest run tests/pi-extension --reporter=dot`: 6 files / 20 tests passed.
- `npm run typecheck`: clean.
- `npm test`: 23 files / 256 tests passed.
- `npm run build`: clean.
- `npx tsx -e "import('./.pi/extensions/preset2agent/index.ts').then(() => console.log('extension import ok'))"`: ok.
- Real Pi CLI smoke with `pi --no-session --mode json --no-builtin-tools --tools preset2agent_get_story_state -p ...`: tool call succeeded, result `{ "historyLength": 0 }`.
- Real Pi CLI smoke with `pi --no-session --mode json --no-builtin-tools --tools preset2agent_generate_story -p ...` and `returnMode='plan'`: tool call succeeded, `planSummary.messageCount=25`, `planSummary.activeNodeCount=32`, `planSummary.worldInfoActivatedCount=3`.

Notes:

- Pi-specific runtime imports (`@earendil-works/pi-ai`, `typebox`, `@earendil-works/pi-coding-agent`) are declared in `pi-types.d.ts` so the project typechecks outside Pi.
- Providers using `@earendil-works/pi-ai` use a dynamic import inside `createPiModelProvider` so unit tests don't fail on missing module.
- Tool parameter schemas are concrete TypeBox-compatible JSON schema objects, keeping local tests independent from Pi runtime packages while preserving `/reload` registration data.
- Review fixes applied: explicit `historyMessages` now starts a fresh replay state, `returnMode='plan'` and `returnMode='details'` serialize useful content for the calling agent, `includeTraceSummary=false` suppresses story trace text, and branch-local persisted state takes precedence over in-memory fallback.
