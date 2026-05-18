import { allocateBudget, approximateTokenCount } from './budget.js';
import { createInChatPrompt, insertInChatMessages } from './in-chat.js';
import { summarizeRegexScripts } from './regex.js';
import {
  createDefaultRuntimeState,
  renderMacros,
} from './macro.js';
import { resolveActiveNodes } from './profile.js';
import type {
  ActivePromptNode,
  DynamicPromptSlots,
  GenerationTrace,
  GenerationType,
  MacroTrace,
  NormalizedRole,
  PresetBundle,
  PromptMessage,
  PromptOrderProfile,
  PromptPlan,
  RenderedNode,
  RuntimeState,
  VariableStore,
} from './types.js';

// ── public types ────────────────────────────────────────────────

export type RenderPromptPlanInput = {
  bundle: PresetBundle;
  profile: PromptOrderProfile;
  dynamicSlots?: DynamicPromptSlots;
  runtimeState?: Partial<RuntimeState>;
  generationType?: GenerationType;
  historyMessages?: PromptMessage[];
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
    content: node.renderedContent,
    sourceNodeIds: [activeNode.node.id],
    slot: activeNode.node.injection.mode,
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

  const initialState = createDefaultRuntimeState({
    variables: runtimeStateOverrides?.variables,
    latestUserMessage: runtimeStateOverrides?.latestUserMessage,
    userName: runtimeStateOverrides?.userName,
    charName: runtimeStateOverrides?.charName,
    seed: runtimeStateOverrides?.seed,
  });

  const { renderedNodes, allMacroTrace, finalState } = renderActiveNodes(
    activeNodes,
    dynamicSlots,
    initialState,
  );

  // Convert to messages — keep empty-content nodes in activeNodes
  // so trace is honest, but exclude them from the final message list.
  const allMessages = renderedNodes.map(toPromptMessage);
  const nonEmptyMessages = allMessages.filter((m) => m.content.length > 0);
  const relativeMessages = nonEmptyMessages.filter((message) => message.slot === 'relative');
  const inChatMessages = nonEmptyMessages.filter((message) => message.slot === 'in-chat');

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

  const historyMessages = input.historyMessages ?? [];
  const inChatResult = historyMessages.length > 0
    ? insertInChatMessages(historyMessages, inChatPrompts)
    : { messages: inChatMessages, trace: [] };
  const messages = [...relativeMessages, ...inChatResult.messages];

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
  };

  return {
    meta: {
      presetName: bundle.meta.name,
      profileId: profile.characterId,
      generationType,
    },
    messages,
    activeNodes,
    dynamicSlots,
    variablesAfterRender: collectFinalState(finalState),
    budget,
    trace,
  };
}
