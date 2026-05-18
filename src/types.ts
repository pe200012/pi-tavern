export type PromptId = string;
export type PromptRole = 'system' | 'user' | 'assistant' | 'model';
export type NormalizedRole = 'system' | 'user' | 'assistant';
export type GenerationType = 'normal' | 'continue' | 'regenerate' | 'swipe' | 'quiet';

export type JsonObject = Record<string, unknown>;

export type RawPreset = JsonObject & {
  prompts?: RawPrompt[];
  prompt_order?: RawPromptOrderProfile[];
  extensions?: RawExtensions;
  temperature?: number;
  top_p?: number;
  top_k?: number;
  openai_max_context?: number;
  openai_max_tokens?: number;
};

export type RawPrompt = JsonObject & {
  identifier?: string;
  name?: string;
  role?: PromptRole;
  content?: string;
  enabled?: boolean;
  marker?: boolean;
  system_prompt?: boolean;
  forbid_overrides?: boolean;
  injection_position?: number;
  injection_depth?: number;
  injection_order?: number;
  injection_trigger?: unknown[];
};

export type RawPromptOrderProfile = JsonObject & {
  character_id?: number;
  order?: RawPromptOrderEntry[];
};

export type RawPromptOrderEntry = JsonObject & {
  identifier?: string;
  enabled?: boolean;
};

export type RawExtensions = JsonObject & {
  regex_scripts?: RawRegexScript[];
  tavern_helper?: {
    scripts?: RawHelperScript[];
    variables?: JsonObject;
  };
  SPreset?: JsonObject;
};

export type RawRegexScript = JsonObject & {
  id?: string;
  scriptName?: string;
  findRegex?: string;
  replaceString?: string;
  placement?: number[];
  disabled?: boolean;
  promptOnly?: boolean;
  markdownOnly?: boolean;
  runOnEdit?: boolean;
};

export type RawHelperScript = JsonObject & {
  type?: string;
  enabled?: boolean;
  name?: string;
  id?: string;
  content?: string;
  button?: unknown;
  data?: unknown;
};

export type PresetMeta = {
  name: string;
  sourcePath: string;
};

export type ModelSettings = {
  temperature?: number;
  topP?: number;
  topK?: number;
  maxContextTokens?: number;
  maxOutputTokens?: number;
};

export type PresetBundle = {
  meta: PresetMeta;
  modelSettings: ModelSettings;
  promptRegistry: PromptRegistry;
  promptOrderProfiles: PromptOrderProfile[];
  runtimeHooks: RuntimeHook[];
  extensionState: JsonObject;
};

export type PromptRegistry = {
  all: PromptNode[];
  byIdentifier: Record<PromptId, PromptNode[]>;
  diagnostics: RegistryDiagnostic[];
};

export type RegistryDiagnostic = {
  kind: 'duplicate-identifier';
  identifier: PromptId;
  sourceIndexes: number[];
};

export type PromptOrderProfile = {
  characterId: number;
  entries: PromptOrderEntry[];
};

export type PromptOrderEntry = {
  identifier: PromptId;
  enabled: boolean;
  sourceIndex: number;
};

export type PromptNode = {
  id: PromptId;
  sourceIndex: number;
  name: string;
  identifier: PromptId;
  role: PromptRole;
  content: string;
  enabled?: boolean;
  marker: boolean;
  systemPrompt: boolean;
  forbidOverrides: boolean;
  injection: PromptInjection;
  tags: string[];
  source: 'preset-prompt' | 'dynamic-slot' | 'extension-prompt';
  raw: RawPrompt;
};

export type PromptInjection =
  | {
      mode: 'relative';
      position: 0;
      depth: number;
      order: number;
    }
  | {
      mode: 'in-chat';
      position: 1;
      depth: number;
      order: number;
    };

export type RuntimeHook = RegexScriptHook | HelperScriptHook;

export type RegexScriptHook = {
  kind: 'regex-script';
  id: string;
  name: string;
  enabled: boolean;
  placement: number[];
  promptOnly: boolean;
  markdownOnly: boolean;
  raw: RawRegexScript;
};

export type HelperScriptHook = {
  kind: 'helper-script';
  id: string;
  name: string;
  enabled: boolean;
  scriptType: string;
  contentLength: number;
  raw: RawHelperScript;
};

export type VariableStore = {
  local: Record<string, string>;
  global: Record<string, string>;
  outlets: Record<string, string>;
};

export type RuntimeState = {
  variables: VariableStore;
  latestUserMessage: string;
  userName: string;
  charName: string;
  seed: number;
};

export type ActivePromptNode = {
  node: PromptNode;
  orderIndex: number;
  enabledBy: 'prompt_order' | 'prompt-node';
  diagnostics: string[];
};

export type DynamicPromptSlots = Partial<Record<string, string>> & {
  chatHistory?: string;
  worldInfoBefore?: string;
  worldInfoAfter?: string;
  dialogueExamples?: string;
};

export type MacroTrace = {
  nodeId: PromptId;
  macro: string;
  operation:
    | 'setvar'
    | 'getvar'
    | 'random'
    | 'trim'
    | 'comment'
    | 'template'
    | 'outlet'
    | 'unknown';
  key?: string;
  valueBefore?: string;
  valueAfter?: string;
  renderedText?: string;
};

export type RenderedNode = {
  activeNode: ActivePromptNode;
  renderedContent: string;
  macroTrace: MacroTrace[];
};

export type PromptMessage = {
  role: NormalizedRole;
  content: string;
  sourceNodeIds: PromptId[];
  slot: 'relative' | 'in-chat';
};

export type InChatPromptMessage = {
  message: PromptMessage;
  depth: number;
  order: number;
  role: NormalizedRole;
};

export type InChatInsertionTrace = {
  sourceNodeIds: PromptId[];
  depth: number;
  order: number;
  role: NormalizedRole;
  insertIndex: number;
  contentLength: number;
};

export type InChatInsertionResult = {
  messages: PromptMessage[];
  trace: InChatInsertionTrace[];
};

export type RegexScriptTrace = {
  id: string;
  name: string;
  enabled: boolean;
  placement: number[];
  promptOnly: boolean;
  markdownOnly: boolean;
  findRegexLength: number;
  replaceStringLength: number;
};

export type BudgetReport = {
  maxContextTokens: number;
  responseReserveTokens: number;
  availableForPrompt: number;
  usedTokens: number;
  tokenCounter: 'approx-chars-div-4';
  messageReports: Array<{
    index: number;
    role: NormalizedRole;
    tokens: number;
    included: boolean;
  }>;
};

export type GenerationTrace = {
  activeNodeIds: PromptId[];
  registryDiagnostics: RegistryDiagnostic[];
  macroTrace: MacroTrace[];
  hookSummary: Array<{
    kind: RuntimeHook['kind'];
    name: string;
    enabled: boolean;
  }>;
  budget: BudgetReport;
  inChatInsertions: InChatInsertionTrace[];
  regexScripts: RegexScriptTrace[];
};

export type PromptPlan = {
  meta: {
    presetName: string;
    profileId: number;
    generationType: GenerationType;
  };
  messages: PromptMessage[];
  activeNodes: ActivePromptNode[];
  dynamicSlots: DynamicPromptSlots;
  variablesAfterRender: VariableStore;
  budget: BudgetReport;
  trace: GenerationTrace;
};

export type TraceSummary = {
  activeNodeCount: number;
  messageCount: number;
  macroEventCount: number;
  setvarCount: number;
  getvarCount: number;
  inChatMessageCount: number;
  hookCount: number;
  registryDiagnosticCount: number;
  usedTokens: number;
  regexScriptCount: number;
  enabledRegexScriptCount: number;
};

export type TraceNodeSummary = {
  index: number;
  id: PromptId;
  name: string;
  role: PromptRole;
  enabledBy: ActivePromptNode['enabledBy'];
  slot: 'relative' | 'in-chat';
  diagnostics: string[];
};

export type TraceArtifact = {
  version: 1;
  meta: PromptPlan['meta'];
  summary: TraceSummary;
  activeNodeOrder: TraceNodeSummary[];
  macroTimeline: MacroTrace[];
  hookSummary: GenerationTrace['hookSummary'];
  registryDiagnostics: RegistryDiagnostic[];
  budget: BudgetReport;
  regexScripts: RegexScriptTrace[];
};

export type StatusBlockParse = {
  tag: string;
  raw: string;
  content: string;
  start: number;
  end: number;
};

export type ActionOption = {
  raw: string;
  label: string;
  index?: number;
};

export type VariablePatch = {
  raw: string;
  scope: 'local' | 'global';
  key: string;
  value: string;
};

export type OutputParseResult = {
  text: string;
  statusBlocks: StatusBlockParse[];
  actionOptions: ActionOption[];
  variablePatches: VariablePatch[];
};
