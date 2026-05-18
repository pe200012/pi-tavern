import type {
  PromptPlan,
  TraceArtifact,
  TraceNodeSummary,
  TraceSummary,
} from './types.js';

export function summarizeTrace(plan: PromptPlan): TraceSummary {
  const macroTimeline = plan.trace.macroTrace;
  return {
    activeNodeCount: plan.activeNodes.length,
    messageCount: plan.messages.length,
    macroEventCount: macroTimeline.length,
    setvarCount: macroTimeline.filter(
      (event) => event.operation === 'setvar',
    ).length,
    getvarCount: macroTimeline.filter(
      (event) => event.operation === 'getvar',
    ).length,
    inChatMessageCount: plan.messages.filter(
      (message) => message.slot === 'in-chat',
    ).length,
    hookCount: plan.trace.hookSummary.length,
    registryDiagnosticCount: plan.trace.registryDiagnostics.length,
    usedTokens: plan.budget.usedTokens,
    regexScriptCount: plan.trace.regexScripts.length,
    enabledRegexScriptCount: plan.trace.regexScripts.filter(
      (script) => script.enabled,
    ).length,
    worldInfoActivatedCount: plan.trace.worldInfo.activatedEntryIds.length,
    worldInfoSkippedCount: plan.trace.worldInfo.skippedEntryIds.length,
    worldInfoUsedTokens: plan.trace.worldInfo.usedTokens,
  };
}

export function createTraceArtifact(plan: PromptPlan): TraceArtifact {
  return {
    version: 1,
    meta: plan.meta,
    summary: summarizeTrace(plan),
    activeNodeOrder: plan.activeNodes.map(toTraceNodeSummary),
    macroTimeline: plan.trace.macroTrace,
    hookSummary: plan.trace.hookSummary,
    registryDiagnostics: plan.trace.registryDiagnostics,
    budget: plan.budget,
    regexScripts: plan.trace.regexScripts,
    worldInfo: plan.trace.worldInfo,
  };
}

export function serializeTraceArtifact(artifact: TraceArtifact): string {
  return `${JSON.stringify(artifact, null, 2)}\n`;
}

function toTraceNodeSummary(
  activeNode: PromptPlan['activeNodes'][number],
  index: number,
): TraceNodeSummary {
  return {
    index,
    id: activeNode.node.id,
    name: activeNode.node.name,
    role: activeNode.node.role,
    enabledBy: activeNode.enabledBy,
    slot: activeNode.node.injection.mode,
    diagnostics: [...activeNode.diagnostics],
  };
}
