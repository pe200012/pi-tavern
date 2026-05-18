import { describe, expect, it } from 'vitest';
import {
  approximateTokenCount,
  allocateBudget,
} from '../src/budget.js';
import type { PromptMessage } from '../src/types.js';

// ── unit: approximateTokenCount ─────────────────────────────────

describe('approximateTokenCount', () => {
  it('returns 1 for 4-character string', () => {
    expect(approximateTokenCount('1234')).toBe(1);
  });

  it('returns 2 for 5-character string', () => {
    expect(approximateTokenCount('12345')).toBe(2);
  });

  it('returns 1 for empty string', () => {
    expect(approximateTokenCount('')).toBe(1);
  });
});

// ── unit: allocateBudget ────────────────────────────────────────

describe('allocateBudget', () => {
  it('includes first message and excludes second when budget is exceeded', () => {
    const messages: PromptMessage[] = [
      {
        role: 'user',
        content: '12345678', // 8 chars / 4 = 2 tokens
        sourceNodeIds: ['n1'],
        slot: 'relative',
      },
      {
        role: 'assistant',
        content: '12345678', // 8 chars / 4 = 2 tokens
        sourceNodeIds: ['n2'],
        slot: 'relative',
      },
    ];

    const report = allocateBudget(messages, {
      maxContextTokens: 5,
      responseReserveTokens: 2,
    });

    // availableForPrompt = 5 - 2 = 3
    expect(report.availableForPrompt).toBe(3);
    expect(report.maxContextTokens).toBe(5);
    expect(report.responseReserveTokens).toBe(2);
    expect(report.tokenCounter).toBe('approx-chars-div-4');

    // Only first message fits (2 <= 3); second would push to 4 > 3
    expect(report.messageReports).toHaveLength(2);
    expect(report.messageReports[0]).toEqual({
      index: 0,
      role: 'user',
      tokens: 2,
      included: true,
    });
    expect(report.messageReports[1]).toEqual({
      index: 1,
      role: 'assistant',
      tokens: 2,
      included: false,
    });

    // usedTokens only counts included messages
    expect(report.usedTokens).toBe(2);
  });

  it('includes all messages when budget is sufficient', () => {
    const messages: PromptMessage[] = [
      {
        role: 'system',
        content: 'hello', // 5 chars / 4 = 2 tokens
        sourceNodeIds: ['s1'],
        slot: 'relative',
      },
      {
        role: 'user',
        content: 'hi', // 2 chars / 4 = 1 token
        sourceNodeIds: ['u1'],
        slot: 'relative',
      },
    ];

    const report = allocateBudget(messages, {
      maxContextTokens: 10,
      responseReserveTokens: 2,
    });

    // availableForPrompt = 10 - 2 = 8, total tokens = 3
    expect(report.messageReports).toHaveLength(2);
    expect(report.messageReports[0]!.included).toBe(true);
    expect(report.messageReports[1]!.included).toBe(true);
    expect(report.usedTokens).toBe(3);
  });

  it('clamps availableForPrompt at zero when reserve exceeds context', () => {
    const messages: PromptMessage[] = [
      {
        role: 'system',
        content: 'abcd',
        sourceNodeIds: ['s1'],
        slot: 'relative',
      },
    ];

    const report = allocateBudget(messages, {
      maxContextTokens: 2,
      responseReserveTokens: 10,
    });

    expect(report.availableForPrompt).toBe(0);
    expect(report.messageReports[0]!.included).toBe(false);
    expect(report.usedTokens).toBe(0);
  });

  it('returns zero usedTokens for empty messages array', () => {
    const report = allocateBudget([], {
      maxContextTokens: 100,
      responseReserveTokens: 10,
    });

    expect(report.availableForPrompt).toBe(90);
    expect(report.messageReports).toHaveLength(0);
    expect(report.usedTokens).toBe(0);
  });
});
