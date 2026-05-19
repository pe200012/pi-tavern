import type { RuntimeTurnResult, VariableStore } from '../../../src/types.js';
import type {
  GetStoryStateParams,
  OutputSummary,
  PlanSummary,
  ResolvedGenerateStoryParams,
  SimpleHistoryMessage,
  StoryRuntimeState,
} from './types.js';

export const STORY_STATE_CUSTOM_TYPE = 'preset2agent-story-state';

function emptyVariables(): VariableStore {
  return { local: {}, global: {}, outlets: {} };
}

export function createInitialStoryState(
  params: ResolvedGenerateStoryParams,
  stateId: string = crypto.randomUUID(),
  now: string = new Date().toISOString(),
): StoryRuntimeState {
  return {
    version: 1,
    stateId,
    presetPath: params.presetPath,
    cardPath: params.cardPath,
    profile: params.profile,
    userName: params.userName,
    charName: params.charName,
    historyMessages: [],
    variables: {
      local: { ...(params.variables?.local ?? {}) },
      global: { ...(params.variables?.global ?? {}) },
      outlets: { ...(params.variables?.outlets ?? {}) },
    },
    updatedAt: now,
  };
}

export function createPlanSummary(result: RuntimeTurnResult): PlanSummary {
  return {
    messageCount: result.plan.messages.length,
    activeNodeCount: result.plan.activeNodes.length,
    worldInfoActivatedCount: result.plan.trace.worldInfo.activatedEntryIds.length,
    regexScriptCount: result.plan.trace.regexScripts.length,
  };
}

export function createOutputSummary(result: RuntimeTurnResult): OutputSummary {
  return {
    textLength: result.output.text.length,
    statusBlockCount: result.output.statusBlocks.length,
    actionOptionCount: result.output.actionOptions.length,
    variablePatchCount: result.output.variablePatches.length,
  };
}

export function updateStoryStateAfterTurn(
  state: StoryRuntimeState,
  params: ResolvedGenerateStoryParams,
  result: RuntimeTurnResult,
  now: string = new Date().toISOString(),
  historyBeforeAssistant?: SimpleHistoryMessage[],
): StoryRuntimeState {
  const normalizedUserMessage = params.nextUserMessage.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const nextHistory = historyBeforeAssistant
    ? [...historyBeforeAssistant, { role: 'assistant' as const, content: result.output.text }]
    : [
        ...state.historyMessages,
        { role: 'user' as const, content: normalizedUserMessage },
        { role: 'assistant' as const, content: result.output.text },
      ];

  return {
    ...state,
    presetPath: params.presetPath,
    cardPath: params.cardPath,
    profile: params.profile,
    userName: params.userName,
    charName: params.charName,
    historyMessages: nextHistory,
    variables: structuredClone(result.stateAfter.variables),
    lastTraceSummary: { ...createPlanSummary(result), ...createOutputSummary(result) },
    updatedAt: now,
  };
}

export function resetStoryState(
  state: StoryRuntimeState,
  stateId: string = crypto.randomUUID(),
  now: string = new Date().toISOString(),
): StoryRuntimeState {
  return {
    ...state,
    stateId,
    historyMessages: [],
    variables: emptyVariables(),
    lastTraceSummary: undefined,
    updatedAt: now,
  };
}

export function createStateSummary(
  state: StoryRuntimeState,
  options: GetStoryStateParams,
): Record<string, unknown> {
  const lastUser = [...state.historyMessages].reverse().find((message) => message.role === 'user');
  const lastAssistant = [...state.historyMessages].reverse().find((message) => message.role === 'assistant');
  return {
    stateId: state.stateId,
    presetPath: state.presetPath,
    cardPath: state.cardPath,
    profile: state.profile,
    userName: state.userName,
    charName: state.charName,
    historyLength: state.historyMessages.length,
    lastUserMessage: lastUser?.content,
    lastAssistantLength: lastAssistant?.content.length ?? 0,
    updatedAt: state.updatedAt,
    historyMessages: options.includeHistory ? state.historyMessages : undefined,
    variables: options.includeVariables ? state.variables : undefined,
    lastTraceSummary: options.includeLastTrace ? state.lastTraceSummary : undefined,
  };
}
