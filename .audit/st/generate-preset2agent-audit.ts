import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  characterBookToWorldInfoEntries,
  createDefaultRuntimeState,
  createTraceArtifact,
  parsePreset,
  readCharacterCardPng,
  renderPromptPlan,
  runPresetAgentTurn,
  selectPromptOrderProfile,
  type PromptMessage,
} from '../../src/index.js';

const outDir = '.audit/st';
mkdirSync(outDir, { recursive: true });
const userMessage = 'We entered Eldoria and found the glade.';
const presetPath = '夏瑾 双鱼座 Beta 0.40.json';
const cardPath = 'default_Seraphina.png';

const rawPreset = JSON.parse(readFileSync(presetPath, 'utf8'));
const bundle = parsePreset(rawPreset, { sourcePath: presetPath });
const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, { characterId: 100001 });
const card = readCharacterCardPng(cardPath);
const cardData = card.data ?? {};
const worldInfoEntries = characterBookToWorldInfoEntries({ card, sourcePath: cardPath });
const firstMes = String(cardData.first_mes ?? card.first_mes ?? '');
const charDescription = String(cardData.description ?? card.description ?? '');
const charPersonality = String(cardData.personality ?? card.personality ?? '');
const scenario = String(cardData.scenario ?? card.scenario ?? '');
const dialogueExamples = String(cardData.mes_example ?? card.mes_example ?? '');
const historyMessages: PromptMessage[] = [
  { role: 'assistant', content: firstMes, sourceNodeIds: ['st:history:first_mes'], slot: 'relative' },
  { role: 'user', content: userMessage, sourceNodeIds: ['st:history:user_message'], slot: 'relative' },
];
const chatHistoryText = `${firstMes}\n${userMessage}`;

function writeJson(name: string, data: unknown) {
  const path = `${outDir}/${name}`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
}

function baseInput(extraDynamicSlots: Record<string, string> = {}) {
  return {
    bundle,
    profile,
    runtimeState: {
      userName: 'User',
      charName: 'Seraphina',
      latestUserMessage: userMessage,
      seed: 1,
    },
    dynamicSlots: {
      charDescription,
      charPersonality,
      scenario,
      dialogueExamples,
      ...extraDynamicSlots,
    },
    historyMessages,
    worldInfo: {
      entries: worldInfoEntries,
      settings: {
        scanDepth: 2,
        includeNames: true,
        tokenBudget: 12000,
        recursiveScan: false,
      },
    },
    generationType: 'normal' as const,
  };
}

const nativePlan = renderPromptPlan(baseInput());
const chatHistorySlotPlan = renderPromptPlan(baseInput({ chatHistory: chatHistoryText }));

writeJson('preset2agent-native-plan.json', nativePlan);
writeJson('preset2agent-native-trace.json', createTraceArtifact(nativePlan));
writeJson('preset2agent-chatHistorySlot-plan.json', chatHistorySlotPlan);
writeJson('preset2agent-chatHistorySlot-trace.json', createTraceArtifact(chatHistorySlotPlan));
writeJson('preset2agent-audit-summary.json', {
  card: { name: card.name, worldInfoEntryTitles: worldInfoEntries.map(e => e.title) },
  native: {
    activeNodeCount: nativePlan.activeNodes.length,
    messageCount: nativePlan.messages.length,
    worldInfoActivated: nativePlan.trace.worldInfo.activatedEntryIds,
    worldInfoRouting: nativePlan.trace.worldInfo.routing,
    messages: nativePlan.messages.map((m, index) => ({ index, role: m.role, slot: m.slot, sourceNodeIds: m.sourceNodeIds, length: m.content.length, start: m.content.slice(0, 100) })),
  },
  chatHistorySlot: {
    activeNodeCount: chatHistorySlotPlan.activeNodes.length,
    messageCount: chatHistorySlotPlan.messages.length,
    worldInfoActivated: chatHistorySlotPlan.trace.worldInfo.activatedEntryIds,
    worldInfoRouting: chatHistorySlotPlan.trace.worldInfo.routing,
    messages: chatHistorySlotPlan.messages.map((m, index) => ({ index, role: m.role, slot: m.slot, sourceNodeIds: m.sourceNodeIds, length: m.content.length, start: m.content.slice(0, 100) })),
  },
});

// ── runtime turn audit ─────────────────────────────────────────

const runtimeResult = await runPresetAgentTurn({
  bundle,
  profile,
  runtimeState: createDefaultRuntimeState({
    userName: 'User',
    charName: 'Seraphina',
    latestUserMessage: userMessage,
    seed: 1,
  }),
  dynamicSlots: {
    charDescription,
    charPersonality,
    scenario,
    dialogueExamples,
  },
  historyMessages,
  worldInfo: {
    entries: worldInfoEntries,
    settings: {
      scanDepth: 2,
      includeNames: true,
      tokenBudget: 12000,
      recursiveScan: false,
    },
  },
  generationType: 'normal',
  provider: {
    name: 'audit-provider',
    async complete(request) {
      return { id: 'audit-runtime-response', model: request.model, text: 'AUDIT_FAKE_RESPONSE', raw: { request } };
    },
  },
  providerOptions: { model: 'audit-model' },
});

writeJson('preset2agent-runtime-result.json', runtimeResult);
