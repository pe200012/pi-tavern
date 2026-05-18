import type { BudgetReport, PromptMessage } from './types.js';

// ── public API ──────────────────────────────────────────────────

export type AllocateBudgetOptions = {
  maxContextTokens: number;
  responseReserveTokens: number;
};

/**
 * Approximate token count by dividing character count by 4.
 * This is a rough estimator for English / mixed text — not a real tokenizer.
 */
export function approximateTokenCount(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Allocate a budget across prompt messages.
 *
 * Currently a simple "include everything" budget — all messages are
 * always included.  A future version may implement truncation when the
 * prompt exceeds the available context window.
 */
export function allocateBudget(
  messages: PromptMessage[],
  options: AllocateBudgetOptions,
): BudgetReport {
  const availableForPrompt =
    options.maxContextTokens - options.responseReserveTokens;

  let usedTokens = 0;
  const messageReports: BudgetReport['messageReports'] = messages.map(
    (msg, index) => {
      const tokens = approximateTokenCount(msg.content);
      usedTokens += tokens;
      return { index, role: msg.role, tokens, included: true };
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
