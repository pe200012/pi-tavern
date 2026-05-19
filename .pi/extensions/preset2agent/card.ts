import { resolve } from 'node:path';
import {
  characterBookToWorldInfoEntries,
  readCharacterCardPng,
} from '../../../src/character-card.js';
import type { DynamicPromptSlots, PromptMessage, WorldInfoInput } from '../../../src/types.js';
import type { SimpleHistoryMessage } from './types.js';

function lf(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

export function toPromptHistoryMessages(history: SimpleHistoryMessage[]): PromptMessage[] {
  return history.map((message, index) => ({
    role: message.role,
    content: lf(message.content),
    sourceNodeIds: [`extension:history:${index}`],
    slot: 'relative' as const,
  }));
}

export function buildCardRuntimeInput(input: {
  cardPath?: string;
  userName: string;
  charName: string;
  nextUserMessage: string;
  existingHistory: SimpleHistoryMessage[];
  cwd: string;
  worldInfoScanText?: string[];
}): {
  dynamicSlots: DynamicPromptSlots;
  historyMessages: PromptMessage[];
  worldInfo?: WorldInfoInput;
} {
  const history: SimpleHistoryMessage[] = [...input.existingHistory];
  const dynamicSlots: DynamicPromptSlots = {};
  let worldInfo: WorldInfoInput | undefined;

  if (input.cardPath) {
    const resolvedCardPath = resolve(input.cwd, input.cardPath);
    const card = readCharacterCardPng(resolvedCardPath);
    const data = card.data ?? {};
    const firstMes = String(data.first_mes ?? card.first_mes ?? '');

    dynamicSlots.charDescription = String(data.description ?? card.description ?? '');
    dynamicSlots.charPersonality = String(data.personality ?? card.personality ?? '');
    dynamicSlots.scenario = String(data.scenario ?? card.scenario ?? '');
    dynamicSlots.dialogueExamples = String(data.mes_example ?? card.mes_example ?? '');

    if (history.length === 0 && firstMes.length > 0) {
      history.push({ role: 'assistant', content: firstMes });
    }

    const entries = characterBookToWorldInfoEntries({ card, sourcePath: resolvedCardPath });
    worldInfo = {
      entries,
      settings: { scanDepth: 2, includeNames: true, tokenBudget: 12000, recursiveScan: false },
      extraScanText: input.worldInfoScanText,
    };
  }

  history.push({ role: 'user', content: input.nextUserMessage });

  return {
    dynamicSlots,
    historyMessages: toPromptHistoryMessages(history),
    worldInfo,
  };
}
