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
  worldInfoExamplesBefore?: string;
  worldInfoExamplesAfter?: string;
  dialogueExamples?: string;
  authorNoteTop?: string;
  authorNoteBottom?: string;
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
  worldInfo: WorldInfoTrace;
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
  worldInfoActivatedCount: number;
  worldInfoSkippedCount: number;
  worldInfoUsedTokens: number;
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
  worldInfo: WorldInfoTrace;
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

// ── World Info types ──────────────────────────────────────────

export type WorldInfoPosition =
  | 'before-char-defs'
  | 'after-char-defs'
  | 'before-examples'
  | 'after-examples'
  | 'author-note-top'
  | 'author-note-bottom'
  | 'in-chat'
  | 'outlet';

export type WorldInfoSelectiveLogic =
  | 'none'
  | 'and-any'
  | 'and-all'
  | 'not-any'
  | 'not-all';

export type WorldInfoTimedEffect = {
  stickyMessages: number;
  cooldownMessages: number;
  delayMessages: number;
};

export type WorldInfoEntry = {
  id: string;
  source: string;
  title: string;
  enabled: boolean;
  keys: string[];
  secondaryKeys: string[];
  selectiveLogic: WorldInfoSelectiveLogic;
  caseSensitive: boolean;
  matchWholeWords: boolean;
  constant: boolean;
  probability: number;
  order: number;
  position: WorldInfoPosition;
  depth: number;
  role: NormalizedRole;
  outletName?: string;
  content: string;
  preventRecursion: boolean;
  nonRecursable: boolean;
  delayUntilRecursion: boolean;
  recursionLevel: number;
  timedEffect: WorldInfoTimedEffect;
  raw?: JsonObject;
};

export type WorldInfoSettings = {
  scanDepth: number;
  includeNames: boolean;
  tokenBudget: number;
  caseSensitive: boolean;
  matchWholeWords: boolean;
  recursiveScan: boolean;
  maxRecursionSteps: number;
};

export type WorldInfoInput = {
  entries: WorldInfoEntry[];
  settings?: Partial<WorldInfoSettings>;
  extraScanText?: string[];
};

export type WorldInfoMatchReason = 'constant' | 'primary-key' | 'regex-key';

export type WorldInfoSkipReason =
  | 'disabled'
  | 'no-primary-match'
  | 'secondary-filter'
  | 'probability'
  | 'budget-exhausted'
  | 'empty-content'
  | 'missing-outlet-name';

export type WorldInfoActivationTraceEvent = {
  entryId: string;
  title: string;
  activated: boolean;
  reason?: WorldInfoMatchReason;
  skipReason?: WorldInfoSkipReason;
  matchedKeys: string[];
  tokenCount: number;
  budgetBefore: number;
  budgetAfter: number;
  position: WorldInfoPosition;
  order: number;
};

export type WorldInfoRoutingTrace = {
  entryId: string;
  position: WorldInfoPosition;
  slot?: keyof DynamicPromptSlots;
  outletName?: string;
  depth?: number;
  role?: NormalizedRole;
  contentLength: number;
};

export type WorldInfoTrace = {
  settings: WorldInfoSettings;
  scannedMessageCount: number;
  scanBufferLength: number;
  activatedEntryIds: string[];
  skippedEntryIds: string[];
  events: WorldInfoActivationTraceEvent[];
  routing: WorldInfoRoutingTrace[];
  usedTokens: number;
  remainingTokens: number;
};

export type WorldInfoActivationResult = {
  dynamicSlots: DynamicPromptSlots;
  inChatPrompts: InChatPromptMessage[];
  outlets: Record<string, string>;
  trace: WorldInfoTrace;
};

// ── Character Card types ──────────────────────────────────────

export type CharacterCardBookEntry = JsonObject & {
  id?: number | string;
  keys?: string[];
  secondary_keys?: string[];
  comment?: string;
  content?: string;
  constant?: boolean;
  selective?: boolean;
  selectiveLogic?: number;
  insertion_order?: number;
  enabled?: boolean;
  position?: string;
  use_regex?: boolean;
  extensions?: JsonObject & {
    position?: number;
    probability?: number;
    useProbability?: boolean;
    depth?: number;
    selectiveLogic?: number;
    outlet_name?: string;
    exclude_recursion?: boolean;
    prevent_recursion?: boolean;
    role?: NormalizedRole | number | string;
  };
};

export type CharacterCardBook = JsonObject & {
  name?: string;
  entries?: CharacterCardBookEntry[];
};

export type CharacterCard = JsonObject & {
  name: string;
  data?: JsonObject & {
    character_book?: CharacterCardBook;
  };
};

// ── output parser types ───────────────────────────────────────

export type OutputParseResult = {
  text: string;
  statusBlocks: StatusBlockParse[];
  actionOptions: ActionOption[];
  variablePatches: VariablePatch[];
};

// ── provider / runtime types ──────────────────────────────────

export type ProviderMessage = {
  role: NormalizedRole;
  content: string;
};

export type ProviderRequest = {
  model: string;
  messages: ProviderMessage[];
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  stream: boolean;
  metadata: {
    presetName: string;
    profileId: number;
    generationType: GenerationType;
  };
};

export type ProviderUsage = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
};

export type ProviderResponse = {
  id: string;
  model: string;
  text: string;
  raw: unknown;
  usage?: ProviderUsage;
};

export type ChatCompletionProvider = {
  name: string;
  complete(request: ProviderRequest): Promise<ProviderResponse>;
};

export type RuntimeOutputTrace = {
  textLength: number;
  statusBlockCount: number;
  actionOptionCount: number;
  variablePatchCount: number;
};

export type RuntimeProviderTrace = {
  name: string;
  model: string;
  messageCount: number;
  responseId: string;
  usage?: ProviderUsage;
};

export type RuntimeReviewStatus = 'pass' | 'fail' | 'warn';

export type RuntimeReviewResult = {
  name: string;
  status: RuntimeReviewStatus;
  message?: string;
};

export type RuntimeReviewTrace = RuntimeReviewResult & {
  kind: 'validator' | 'critic';
};

export type RuntimeValidator = {
  name: string;
  check(output: OutputParseResult, plan: PromptPlan): RuntimeReviewResult | Promise<RuntimeReviewResult>;
};

export type RuntimeCritic = {
  name: string;
  review(output: OutputParseResult, plan: PromptPlan): RuntimeReviewResult | Promise<RuntimeReviewResult>;
};

export type RuntimeTrace = {
  provider: RuntimeProviderTrace;
  output: RuntimeOutputTrace;
  generationTrace: GenerationTrace;
  reviews: RuntimeReviewTrace[];
};

export type RuntimeTurnResult = {
  plan: PromptPlan;
  providerRequest: ProviderRequest;
  providerResponse: ProviderResponse;
  output: OutputParseResult;
  stateAfter: RuntimeState;
  trace: RuntimeTrace;
};
