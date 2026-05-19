import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createDefaultRuntimeState } from '../../../src/macro.js';
import { parsePreset } from '../../../src/parser.js';
import { selectPromptOrderProfile } from '../../../src/profile.js';
import { renderPromptPlan } from '../../../src/render.js';
import { runPresetAgentTurn } from '../../../src/runtime.js';
import type { ChatCompletionProvider, RuntimeTurnResult } from '../../../src/types.js';
import { mergeGenerateStoryParams } from './config.js';
import { buildCardRuntimeInput } from './card.js';
import {
  createInitialStoryState,
  createOutputSummary,
  createPlanSummary,
  updateStoryStateAfterTurn,
} from './state.js';
import type {
  GenerateStoryDetails,
  GenerateStoryParams,
  Preset2AgentExtensionConfig,
  SimpleHistoryMessage,
  StoryRuntimeState,
} from './types.js';

export type GenerateProviderFactory = (input: {
  providerMode: ReturnType<typeof mergeGenerateStoryParams>['provider'];
}) => Promise<{ provider: ChatCompletionProvider; modelLabel: string }>;

export type ExecuteGenerateStoryInput = {
  cwd: string;
  config: Preset2AgentExtensionConfig;
  params: GenerateStoryParams;
  state: StoryRuntimeState | undefined;
  providerFactory: GenerateProviderFactory;
  now?: () => string;
  stateIdFactory?: () => string;
};

function visibleText(story: string | undefined, details: GenerateStoryDetails, includeTraceSummary: boolean): string {
  if (details.returnMode === 'plan') {
    return JSON.stringify({
      returnMode: details.returnMode,
      stateId: details.stateId,
      presetPath: details.presetPath,
      cardPath: details.cardPath,
      profile: details.profile,
      provider: details.provider,
      planSummary: details.planSummary,
      outputSummary: details.outputSummary,
      plan: details.runtimeResult?.plan,
      providerRequest: details.runtimeResult?.providerRequest,
      trace: details.runtimeResult?.trace,
    }, null, 2);
  }

  if (details.returnMode === 'details') {
    return JSON.stringify(details, null, 2);
  }

  if (!includeTraceSummary) {
    return story ?? '';
  }

  const trace = `Trace: ${details.planSummary.messageCount} messages · ${details.planSummary.activeNodeCount} active prompts · ${details.planSummary.worldInfoActivatedCount} world info entries · ${details.outputSummary.variablePatchCount} variable patches`;
  return story ? `${story}\n\n---\n${trace}` : trace;
}

function createDryRunResult(plan: ReturnType<typeof renderPromptPlan>): RuntimeTurnResult {
  return {
    plan,
    providerRequest: { model: 'plan-only', messages: plan.messages.map(({ role, content }) => ({ role, content })), stream: false, metadata: plan.meta },
    providerResponse: { id: 'plan-only', model: 'plan-only', text: '', raw: { planOnly: true } },
    output: { text: '', statusBlocks: [], actionOptions: [], variablePatches: [] },
    stateAfter: createDefaultRuntimeState({ variables: plan.variablesAfterRender }),
    trace: {
      provider: { name: 'plan-only', model: 'plan-only', messageCount: plan.messages.length, responseId: 'plan-only' },
      output: { textLength: 0, statusBlockCount: 0, actionOptionCount: 0, variablePatchCount: 0 },
      generationTrace: plan.trace,
      reviews: [],
    },
  };
}

export async function executeGenerateStory(input: ExecuteGenerateStoryInput): Promise<{
  toolResult: { content: Array<{ type: 'text'; text: string }>; details: GenerateStoryDetails; terminate: boolean };
  details: GenerateStoryDetails;
  nextState?: StoryRuntimeState;
}> {
  const now = input.now ?? (() => new Date().toISOString());
  const stateIdFactory = input.stateIdFactory ?? (() => crypto.randomUUID());
  const params = mergeGenerateStoryParams(input.config, input.params);
  const rawPreset = JSON.parse(readFileSync(resolve(input.cwd, params.presetPath), 'utf8'));
  const bundle = parsePreset(rawPreset, { sourcePath: params.presetPath });
  const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, { characterId: params.profile });
  const hasExplicitHistoryOverride = params.historyMessages !== undefined;
  const baseState = params.resetState || hasExplicitHistoryOverride || !input.state
    ? createInitialStoryState(params, stateIdFactory(), now())
    : input.state;

  const existingHistory = params.historyMessages ?? baseState.historyMessages;
  const cardInput = buildCardRuntimeInput({
    cardPath: params.cardPath,
    userName: params.userName,
    charName: params.charName,
    nextUserMessage: params.nextUserMessage,
    existingHistory,
    cwd: input.cwd,
    worldInfoScanText: params.worldInfoScanText,
  });

  const runtimeState = createDefaultRuntimeState({
    latestUserMessage: params.nextUserMessage,
    userName: params.userName,
    charName: params.charName,
    variables: params.variables ?? baseState.variables,
  });

  let runtimeResult: RuntimeTurnResult;
  let modelLabel = 'plan-only';

  if (params.returnMode === 'plan') {
    const plan = renderPromptPlan({
      bundle,
      profile,
      dynamicSlots: cardInput.dynamicSlots,
      runtimeState,
      historyMessages: cardInput.historyMessages,
      worldInfo: cardInput.worldInfo,
      generationType: 'normal',
    });
    runtimeResult = createDryRunResult(plan);
  } else {
    const providerBundle = await input.providerFactory({ providerMode: params.provider });
    modelLabel = providerBundle.modelLabel;
    runtimeResult = await runPresetAgentTurn({
      bundle,
      profile,
      dynamicSlots: cardInput.dynamicSlots,
      runtimeState,
      historyMessages: cardInput.historyMessages,
      worldInfo: cardInput.worldInfo,
      provider: providerBundle.provider,
      providerOptions: { model: modelLabel },
    });
  }

  const details: GenerateStoryDetails = {
    story: runtimeResult.output.text || undefined,
    returnMode: params.returnMode,
    stateId: baseState.stateId,
    presetPath: params.presetPath,
    cardPath: params.cardPath,
    profile: params.profile,
    provider: { mode: params.provider.mode, model: modelLabel },
    planSummary: createPlanSummary(runtimeResult),
    outputSummary: createOutputSummary(runtimeResult),
    runtimeResult,
  };

  const historyBeforeAssistant: SimpleHistoryMessage[] = cardInput.historyMessages.map((message) => ({
    role: message.role,
    content: message.content,
  }));
  const nextState = params.persistState && params.returnMode !== 'plan'
    ? updateStoryStateAfterTurn(baseState, params, runtimeResult, now(), historyBeforeAssistant)
    : undefined;

  return {
    toolResult: {
      content: [{ type: 'text', text: visibleText(runtimeResult.output.text || undefined, details, params.includeTraceSummary) }],
      details,
      terminate: params.returnMode === 'story',
    },
    details,
    nextState,
  };
}
