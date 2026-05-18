import type { BudgetReport, PromptMessage } from './types.js';

// ── public API ──────────────────────────────────────────────────

export type AllocateBudgetOptions = {
  maxContextTokens: number;
  responseReserveTokens: number;
};

/**
 * Approximate token count by dividing character count by 4.
 * This is a rough estimator for English / mixed text — not a real tokenizer.
 * Returns at least 1 for any string (every message consumes ≥1 token).
 */
export function approximateTokenCount(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Allocate a budget across prompt messages using greedy inclusion.
 *
 * Messages are included in order until the cumulative token count would
 * exceed `availableForPrompt`.  Messages that don't fit are marked
 * `included: false` and excluded from `usedTokens`.
 */
export function allocateBudget(
  messages: PromptMessage[],
  options: AllocateBudgetOptions,
): BudgetReport {
  const availableForPrompt = Math.max(
    0,
    options.maxContextTokens - options.responseReserveTokens,
  );

  let usedTokens = 0;
  const messageReports: BudgetReport['messageReports'] = messages.map(
    (msg, index) => {
      const tokens = approximateTokenCount(msg.content);
      if (usedTokens + tokens <= availableForPrompt) {
        usedTokens += tokens;
        return { index, role: msg.role, tokens, included: true };
      }
      return { index, role: msg.role, tokens, included: false };
    },
  );

  return {
    maxContextTokens: options.maxContextTokens,
    responseReserveTokens: options.responseReserveTokens,
    availableForPrompt,
    usedTokens,
    tokenCounter: 'approx-chars-div-4',
    messageReports,
  };
}
