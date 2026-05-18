import { allocateBudget, approximateTokenCount } from './budget.js';
import { createInChatPrompt, insertInChatMessages } from './in-chat.js';
import { summarizeRegexScripts } from './regex.js';
import {
  createDefaultRuntimeState,
  renderMacros,
} from './macro.js';
import { resolveActiveNodes } from './profile.js';
import {
  activateWorldInfo,
  createEmptyWorldInfoTrace,
} from './world-info.js';
import type {
  ActivePromptNode,
  DynamicPromptSlots,
  GenerationTrace,
  GenerationType,
  MacroTrace,
  NormalizedRole,
  PresetBundle,
  InChatPromptMessage,
  PromptMessage,
  PromptOrderProfile,
  PromptPlan,
  RenderedNode,
  RuntimeState,
  VariableStore,
  WorldInfoInput,
} from './types.js';

// ── public types ────────────────────────────────────────────────

export type RenderPromptPlanInput = {
  bundle: PresetBundle;
  profile: PromptOrderProfile;
  dynamicSlots?: DynamicPromptSlots;
  runtimeState?: Partial<RuntimeState>;
  generationType?: GenerationType;
  historyMessages?: PromptMessage[];
  worldInfo?: WorldInfoInput;
};

// ── internal helpers ────────────────────────────────────────────

function defaultDynamicSlots(): DynamicPromptSlots {
  return {};
}

function defaultGenerationType(): GenerationType {
  return 'normal';
}

/** Normalize a prompt role into the three canonical roles. */
export function normalizeRole(role: string): NormalizedRole {
  if (role === 'assistant' || role === 'model') return 'assistant';
  if (role === 'user') return 'user';
  return 'system';
}

/**
 * Resolve the content text for a node.
 *
 * Marker nodes (node.marker === true) may be overridden via
 * dynamicSlots — e.g. `charDescription`, `worldInfoBefore`.
 * Non-marker nodes always use their static content.
 */
export function resolveNodeContent(
  node: ActivePromptNode['node'],
  dynamicSlots: DynamicPromptSlots,
): string {
  if (node.marker && dynamicSlots[node.identifier] !== undefined) {
    return dynamicSlots[node.identifier]!;
  }
  return node.content;
}

/** Convert a rendered node into a PromptMessage (role-normalized). */
export function toPromptMessage(node: RenderedNode): PromptMessage {
  const activeNode = node.activeNode;
  return {
    role: normalizeRole(activeNode.node.role),
    content: normalizePayloadLineEndings(node.renderedContent),
    sourceNodeIds: [activeNode.node.id],
    slot: activeNode.node.injection.mode,
  };
}

/** Normalize line endings for provider payload messages. */
export function normalizePayloadLineEndings(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function normalizePromptMessageForPayload(message: PromptMessage): PromptMessage {
  const content = normalizePayloadLineEndings(message.content);
  return content === message.content ? message : { ...message, content };
}

function normalizeInChatPromptForPayload(
  prompt: InChatPromptMessage,
): InChatPromptMessage {
  return {
    ...prompt,
    message: normalizePromptMessageForPayload(prompt.message),
  };
}

/**
 * Walk through active nodes in order, rendering each with `renderMacros`.
 *
 * State flows forward: setvar operations from one node affect later nodes.
 */
function renderActiveNodes(
  activeNodes: ActivePromptNode[],
  dynamicSlots: DynamicPromptSlots,
  initialState: RuntimeState,
): {
  renderedNodes: RenderedNode[];
  allMacroTrace: MacroTrace[];
  finalState: RuntimeState;
} {
  const currentState: RuntimeState = structuredClone(initialState);
  const renderedNodes: RenderedNode[] = [];
  const allMacroTrace: MacroTrace[] = [];

  for (const activeNode of activeNodes) {
    const content = resolveNodeContent(activeNode.node, dynamicSlots);
    const result = renderMacros({
      nodeId: activeNode.node.id,
      text: content,
      state: currentState,
    });

    // Advance state by replaying any setvar operations from this node.
    for (const entry of result.trace) {
      if (
        entry.operation === 'setvar' &&
        typeof entry.key === 'string' &&
        entry.valueAfter !== undefined
      ) {
        currentState.variables.local[entry.key] = entry.valueAfter;
      }
    }

    renderedNodes.push({
      activeNode,
      renderedContent: result.renderedText,
      macroTrace: result.trace,
    });

    allMacroTrace.push(...result.trace);
  }

  return { renderedNodes, allMacroTrace, finalState: currentState };
}

/** Build the final VariableStore snapshot from a RuntimeState. */
function collectFinalState(state: RuntimeState): VariableStore {
  return {
    local: { ...state.variables.local },
    global: { ...state.variables.global },
    outlets: { ...state.variables.outlets },
  };
}

/** Build the runtime hook summary for the trace. */
function buildHookSummary(
  bundle: PresetBundle,
): GenerationTrace['hookSummary'] {
  return bundle.runtimeHooks.map((hook) => ({
    kind: hook.kind,
    name: hook.name,
    enabled: hook.enabled,
  }));
}

// ── dynamic slot / outlet merge ─────────────────────────────────

function appendText(
  existing: string | undefined,
  addition: string | undefined,
): string | undefined {
  if (!addition || addition.length === 0) return existing;
  if (!existing || existing.length === 0) return addition;
  return `${existing}\n\n${addition}`;
}

function mergeDynamicSlots(
  base: DynamicPromptSlots,
  worldInfoSlots: DynamicPromptSlots,
): DynamicPromptSlots {
  const merged: DynamicPromptSlots = { ...base };
  for (const key of Object.keys(worldInfoSlots)) {
    const typedKey = key as keyof DynamicPromptSlots;
    const result = appendText(base[typedKey], worldInfoSlots[typedKey]);
    if (result !== undefined) {
      merged[typedKey] = result;
    }
  }
  return merged;
}

function mergeOutletStores(
  base: Record<string, string>,
  worldInfoOutlets: Record<string, string>,
): Record<string, string> {
  const merged = { ...base };
  for (const name of Object.keys(worldInfoOutlets)) {
    merged[name] = appendText(merged[name], worldInfoOutlets[name]) ?? '';
  }
  return merged;
}

function isChatHistoryAnchor(message: PromptMessage): boolean {
  return message.sourceNodeIds.includes('chatHistory');
}

function assembleMessagesWithHistoryAnchor(
  relativeMessagesIncludingEmpty: PromptMessage[],
  historyBlockMessages: PromptMessage[],
): PromptMessage[] {
  const hasChatHistoryAnchor = relativeMessagesIncludingEmpty.some(isChatHistoryAnchor);

  if (!hasChatHistoryAnchor) {
    return [
      ...relativeMessagesIncludingEmpty.filter((message) => message.content.length > 0),
      ...historyBlockMessages,
    ];
  }

  const messages: PromptMessage[] = [];

  for (const message of relativeMessagesIncludingEmpty) {
    if (isChatHistoryAnchor(message)) {
      messages.push(...historyBlockMessages);
      continue;
    }

    if (message.content.length > 0) {
      messages.push(message);
    }
  }

  return messages;
}

// ── main render function ────────────────────────────────────────

export function renderPromptPlan(
  input: RenderPromptPlanInput,
): PromptPlan {
  const {
    bundle,
    profile,
    dynamicSlots = defaultDynamicSlots(),
    runtimeState: runtimeStateOverrides,
    generationType = defaultGenerationType(),
  } = input;

  const activeNodes = resolveActiveNodes(bundle.promptRegistry, profile);

  const historyMessages = (input.historyMessages ?? []).map(
    normalizePromptMessageForPayload,
  );

  const initialState = createDefaultRuntimeState({
    variables: runtimeStateOverrides?.variables,
    latestUserMessage: runtimeStateOverrides?.latestUserMessage,
    userName: runtimeStateOverrides?.userName,
    charName: runtimeStateOverrides?.charName,
    seed: runtimeStateOverrides?.seed,
  });

  // ── World Info activation ──────────────────────────────────

  const worldInfoResult = input.worldInfo
    ? activateWorldInfo({
        entries: input.worldInfo.entries,
        historyMessages,
        runtimeState: initialState,
        settings: input.worldInfo.settings,
        extraScanText: input.worldInfo.extraScanText,
      })
    : {
        dynamicSlots: {} as DynamicPromptSlots,
        inChatPrompts: [] as InChatPromptMessage[],
        outlets: {} as Record<string, string>,
        trace: createEmptyWorldInfoTrace(undefined),
      };

  const dynamicSlotsWithWorldInfo = mergeDynamicSlots(
    dynamicSlots,
    worldInfoResult.dynamicSlots,
  );

  const initialStateWithOutlets: RuntimeState = {
    ...initialState,
    variables: {
      ...initialState.variables,
      outlets: mergeOutletStores(
        initialState.variables.outlets,
        worldInfoResult.outlets,
      ),
    },
  };

  const { renderedNodes, allMacroTrace, finalState } = renderActiveNodes(
    activeNodes,
    dynamicSlotsWithWorldInfo,
    initialStateWithOutlets,
  );

  // Convert to messages — keep empty-content nodes in activeNodes
  // so trace is honest, but exclude them from the final message list.
  const allMessages = renderedNodes.map(toPromptMessage);
  const nonEmptyMessages = allMessages.filter((m) => m.content.length > 0);
  const relativeMessagesIncludingEmpty = allMessages.filter((message) => message.slot === 'relative');
  const relativeMessages = relativeMessagesIncludingEmpty.filter((message) => message.content.length > 0);
  const inChatPrompts = renderedNodes
    .map((node) => ({ node, message: toPromptMessage(node) }))
    .filter((item) => item.message.content.length > 0 && item.message.slot === 'in-chat')
    .map((item) => {
      const injection = item.node.activeNode.node.injection;
      return createInChatPrompt(item.message, {
        depth: injection.depth,
        order: injection.order,
      });
    });

  const combinedInChatPrompts = [
    ...inChatPrompts,
    ...worldInfoResult.inChatPrompts,
  ].map(normalizeInChatPromptForPayload);

  const inChatResult = historyMessages.length > 0
    ? insertInChatMessages(historyMessages, combinedInChatPrompts)
    : {
        messages: combinedInChatPrompts.map((prompt) => prompt.message),
        trace: [],
      };
  const messages = historyMessages.length > 0
    ? assembleMessagesWithHistoryAnchor(relativeMessagesIncludingEmpty, inChatResult.messages)
    : [...relativeMessages, ...inChatResult.messages];

  // Budget
  const budget = allocateBudget(messages, {
    maxContextTokens: bundle.modelSettings.maxContextTokens ?? 200000,
    responseReserveTokens: bundle.modelSettings.maxOutputTokens ?? 4096,
  });

  const trace: GenerationTrace = {
    activeNodeIds: activeNodes.map((n) => n.node.id),
    registryDiagnostics: bundle.promptRegistry.diagnostics,
    macroTrace: allMacroTrace,
    hookSummary: buildHookSummary(bundle),
    budget,
    inChatInsertions: inChatResult.trace,
    regexScripts: summarizeRegexScripts(bundle.runtimeHooks),
    worldInfo: worldInfoResult.trace,
  };

  return {
    meta: {
      presetName: bundle.meta.name,
      profileId: profile.characterId,
      generationType,
    },
    messages,
    activeNodes,
    dynamicSlots: dynamicSlotsWithWorldInfo,
    variablesAfterRender: collectFinalState(finalState),
    budget,
    trace,
  };
}
