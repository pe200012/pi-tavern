import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { DEFAULT_EXTENSION_CONFIG } from './config.js';
import { executeGenerateStory } from './generate.js';
import { createOpenAIProviderFromOverride, getProviderModelLabel, resolvePiModelProvider } from './providers.js';
import { createStateSummary, resetStoryState, STORY_STATE_CUSTOM_TYPE } from './state.js';
import type { GenerateStoryParams, StoryRuntimeState } from './types.js';

type JsonSchema = Record<string, unknown>;

const textSchema = (description: string): JsonSchema => ({ type: 'string', description });
const booleanSchema = (description: string): JsonSchema => ({ type: 'boolean', description });
const numberSchema = (description: string): JsonSchema => ({ type: 'number', description });
const stringEnumSchema = (values: string[], description: string): JsonSchema => ({
  type: 'string',
  enum: values,
  description,
});

const providerSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['mode'],
  properties: {
    mode: stringEnumSchema(
      ['currentPiModel', 'piModel', 'openaiCompatible'],
      'Provider mode: current Pi model, named Pi model, or OpenAI-compatible endpoint.',
    ),
    provider: textSchema('Pi provider id used when mode is piModel.'),
    model: textSchema('Model id for piModel or openaiCompatible mode.'),
    endpoint: textSchema('OpenAI-compatible chat completions endpoint URL.'),
    apiKeyEnv: textSchema('Environment variable containing the endpoint API key.'),
    apiKey: textSchema('Endpoint API key. Prefer apiKeyEnv for persisted usage.'),
  },
};

const historyMessageSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['role', 'content'],
  properties: {
    role: stringEnumSchema(['system', 'user', 'assistant'], 'Message role.'),
    content: textSchema('Message text.'),
  },
};

const variablesSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    local: { type: 'object', additionalProperties: { type: 'string' }, description: 'Local macro variables.' },
    global: { type: 'object', additionalProperties: { type: 'string' }, description: 'Global macro variables.' },
    outlets: { type: 'object', additionalProperties: { type: 'string' }, description: 'Outlet macro variables.' },
  },
};

export const generateStoryParameters: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['nextUserMessage'],
  properties: {
    nextUserMessage: textSchema('The next user/action message to feed into the story runtime.'),
    presetPath: textSchema('Project-relative or absolute SillyTavern preset JSON path.'),
    cardPath: textSchema('Project-relative or absolute SillyTavern character PNG path.'),
    profile: numberSchema('SillyTavern prompt_order profile id.'),
    userName: textSchema('User display name for macro rendering.'),
    charName: textSchema('Character display name for macro rendering.'),
    provider: providerSchema,
    returnMode: stringEnumSchema(['story', 'details', 'plan'], 'Output mode.'),
    persistState: booleanSchema('Persist the resulting story state into the Pi session.'),
    resetState: booleanSchema('Start this generation from a fresh story state.'),
    historyMessages: { type: 'array', items: historyMessageSchema, description: 'Explicit history override.' },
    variables: variablesSchema,
    worldInfoScanText: { type: 'array', items: { type: 'string' }, description: 'Additional text scanned for World Info activation.' },
  },
};

export const getStoryStateParameters: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    includeHistory: booleanSchema('Include persisted history messages.'),
    includeVariables: booleanSchema('Include persisted macro variable stores.'),
    includeLastTrace: booleanSchema('Include the last trace summary.'),
  },
};

export const resetStoryStateParameters: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['confirm'],
  properties: {
    confirm: { type: 'string', const: 'reset', description: 'Must be exactly reset.' },
  },
};

function findLatestState(ctx: { sessionManager?: { getBranch?: () => unknown[] } }): StoryRuntimeState | undefined {
  const branch = ctx.sessionManager?.getBranch?.() ?? [];
  for (let index = branch.length - 1; index >= 0; index -= 1) {
    const entry = branch[index] as { type?: string; customType?: string; data?: unknown; message?: { toolName?: string; details?: unknown } };
    if (entry.type === 'custom' && entry.customType === STORY_STATE_CUSTOM_TYPE) {
      return entry.data as StoryRuntimeState;
    }
    if (entry.type === 'message' && entry.message?.toolName === 'preset2agent_generate_story') {
      const details = entry.message.details as { nextState?: StoryRuntimeState } | undefined;
      if (details?.nextState) return details.nextState;
    }
  }
  return undefined;
}

export default function preset2agentExtension(pi: ExtensionAPI) {
  let inMemoryState: StoryRuntimeState | undefined;

  pi.registerTool({
    name: 'preset2agent_generate_story',
    label: 'Preset2Agent Generate Story',
    description: 'Generate the next story response through the audited preset2agent runtime loop.',
    promptSnippet: 'Generate SillyTavern-preset story text through preset2agent runtime',
    promptGuidelines: [
      'Use preset2agent_generate_story when the user asks to continue the story using the configured SillyTavern preset.',
      'Call preset2agent_generate_story with the user story action as nextUserMessage; pass provider only when the user requests a specific model or endpoint.',
    ],
    parameters: generateStoryParameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const result = await executeGenerateStory({
        cwd: ctx.cwd,
        config: DEFAULT_EXTENSION_CONFIG,
        params: params as GenerateStoryParams,
        state: (params as GenerateStoryParams).resetState ? undefined : findLatestState(ctx) ?? inMemoryState,
        providerFactory: async ({ providerMode }) => {
          if (providerMode.mode === 'openaiCompatible') {
            return { provider: createOpenAIProviderFromOverride(providerMode), modelLabel: providerMode.model };
          }
          const provider = resolvePiModelProvider({
            provider: providerMode,
            currentModel: ctx.model,
            modelRegistry: ctx.modelRegistry,
            signal,
          });
          const modelLabel = providerMode.mode === 'currentPiModel' && ctx.model
            ? getProviderModelLabel({ mode: 'piModel', provider: ctx.model.provider, model: ctx.model.id })
            : getProviderModelLabel(providerMode);
          return { provider, modelLabel };
        },
      });

      if (result.nextState) {
        inMemoryState = result.nextState;
        pi.appendEntry(STORY_STATE_CUSTOM_TYPE, result.nextState);
      }

      return {
        ...result.toolResult,
        details: { ...result.toolResult.details, nextState: result.nextState },
      };
    },
  });

  pi.registerTool({
    name: 'preset2agent_get_story_state',
    label: 'Preset2Agent Get Story State',
    description: 'Inspect the persisted preset2agent story state.',
    parameters: getStoryStateParameters,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const state = findLatestState(ctx) ?? inMemoryState;
      const summary = state ? createStateSummary(state, params as { includeHistory?: boolean; includeVariables?: boolean; includeLastTrace?: boolean }) : { historyLength: 0 };
      return { content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }], details: summary };
    },
  });

  pi.registerTool({
    name: 'preset2agent_reset_story_state',
    label: 'Preset2Agent Reset Story State',
    description: 'Reset the persisted preset2agent story state. Requires confirm="reset".',
    parameters: resetStoryStateParameters,
    async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
      const state = findLatestState(ctx) ?? inMemoryState;
      if (state) {
        inMemoryState = resetStoryState(state);
        pi.appendEntry(STORY_STATE_CUSTOM_TYPE, inMemoryState);
      } else {
        inMemoryState = undefined;
      }
      const summary = inMemoryState ? createStateSummary(inMemoryState, { includeHistory: false }) : { historyLength: 0 };
      return { content: [{ type: 'text', text: 'Preset2Agent story state reset.' }], details: summary };
    },
  });

  pi.registerCommand('preset2agent-state', {
    description: 'Show preset2agent story state summary',
    handler: async (_args, ctx) => {
      const state = findLatestState(ctx) ?? inMemoryState;
      const summary = state ? createStateSummary(state, { includeLastTrace: true }) : { historyLength: 0 };
      ctx.ui.notify(`Preset2Agent state: ${JSON.stringify(summary)}`, 'info');
    },
  });
}
