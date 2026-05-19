import type { RuntimeTurnResult, VariableStore } from '../../../src/types.js';

export type ReturnMode = 'story' | 'details' | 'plan';

export type ProviderOverride =
  | { mode: 'currentPiModel' }
  | { mode: 'piModel'; provider: string; model: string }
  | {
      mode: 'openaiCompatible';
      endpoint: string;
      model: string;
      apiKeyEnv?: string;
      apiKey?: string;
    };

export type Preset2AgentExtensionConfig = {
  presetPath: string;
  cardPath?: string;
  profile?: number;
  userName: string;
  charName: string;
  defaultProvider?: ProviderOverride;
  output: {
    returnMode: ReturnMode;
    includeTraceSummary: boolean;
    persistState: boolean;
  };
};

export type SimpleHistoryMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export type GenerateStoryParams = {
  nextUserMessage: string;
  presetPath?: string;
  cardPath?: string;
  profile?: number;
  userName?: string;
  charName?: string;
  provider?: ProviderOverride;
  returnMode?: ReturnMode;
  persistState?: boolean;
  resetState?: boolean;
  historyMessages?: SimpleHistoryMessage[];
  variables?: Partial<VariableStore>;
  worldInfoScanText?: string[];
};

export type ResolvedGenerateStoryParams = {
  nextUserMessage: string;
  presetPath: string;
  cardPath?: string;
  profile?: number;
  userName: string;
  charName: string;
  provider: ProviderOverride;
  returnMode: ReturnMode;
  includeTraceSummary: boolean;
  persistState: boolean;
  resetState: boolean;
  historyMessages?: SimpleHistoryMessage[];
  variables?: Partial<VariableStore>;
  worldInfoScanText: string[];
};

export type PlanSummary = {
  messageCount: number;
  activeNodeCount: number;
  worldInfoActivatedCount: number;
  regexScriptCount: number;
};

export type OutputSummary = {
  textLength: number;
  statusBlockCount: number;
  actionOptionCount: number;
  variablePatchCount: number;
};

export type StoryRuntimeState = {
  version: 1;
  stateId: string;
  presetPath: string;
  cardPath?: string;
  profile?: number;
  userName: string;
  charName: string;
  historyMessages: SimpleHistoryMessage[];
  variables: VariableStore;
  lastTraceSummary?: PlanSummary & OutputSummary;
  updatedAt: string;
};

export type GenerateStoryDetails = {
  story?: string;
  returnMode: ReturnMode;
  stateId: string;
  presetPath: string;
  cardPath?: string;
  profile?: number;
  provider: {
    mode: ProviderOverride['mode'];
    model: string;
  };
  planSummary: PlanSummary;
  outputSummary: OutputSummary;
  runtimeResult?: RuntimeTurnResult;
};

export type GetStoryStateParams = {
  includeHistory?: boolean;
  includeVariables?: boolean;
  includeLastTrace?: boolean;
};

export type ResetStoryStateParams = {
  confirm: 'reset';
};
