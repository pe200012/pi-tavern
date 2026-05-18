import type {
  InChatInsertionResult,
  InChatInsertionTrace,
  InChatPromptMessage,
  NormalizedRole,
  PromptMessage,
} from './types.js';

export type CreateInChatPromptOptions = {
  depth: number;
  order: number;
};

export function createInChatPrompt(
  message: PromptMessage,
  options: CreateInChatPromptOptions,
): InChatPromptMessage {
  return {
    message: { ...message, slot: 'in-chat' },
    depth: options.depth,
    order: options.order,
    role: message.role,
  };
}

export function roleSortRank(role: NormalizedRole): number {
  if (role === 'user') return 0;
  if (role === 'assistant') return 1;
  return 2;
}

export function insertionIndexForDepth(historyLength: number, depth: number): number {
  if (depth <= 0) return historyLength;
  return Math.max(0, historyLength - depth);
}

export function insertInChatMessages(
  historyMessages: PromptMessage[],
  insertions: InChatPromptMessage[],
): InChatInsertionResult {
  const grouped = new Map<number, InChatPromptMessage[]>();
  for (const insertion of insertions) {
    const insertIndex = insertionIndexForDepth(historyMessages.length, insertion.depth);
    const bucket = grouped.get(insertIndex) ?? [];
    bucket.push(insertion);
    grouped.set(insertIndex, bucket);
  }

  const output: PromptMessage[] = [];
  const trace: InChatInsertionTrace[] = [];

  for (let index = 0; index <= historyMessages.length; index += 1) {
    const bucket = grouped.get(index) ?? [];
    const sortedBucket = [...bucket].sort((left, right) => {
      const roleDiff = roleSortRank(left.role) - roleSortRank(right.role);
      if (roleDiff !== 0) return roleDiff;
      return left.order - right.order;
    });

    for (const insertion of sortedBucket) {
      output.push(insertion.message);
      trace.push({
        sourceNodeIds: [...insertion.message.sourceNodeIds],
        depth: insertion.depth,
        order: insertion.order,
        role: insertion.role,
        insertIndex: index,
        contentLength: insertion.message.content.length,
      });
    }

    if (index < historyMessages.length) {
      output.push(historyMessages[index]!);
    }
  }

  return { messages: output, trace };
}
