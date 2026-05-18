import { describe, expect, it } from 'vitest';
import {
  createInChatPrompt,
  insertInChatMessages,
  roleSortRank,
} from '../src/in-chat.js';
import type { PromptMessage } from '../src/types.js';

function msg(role: PromptMessage['role'], content: string): PromptMessage {
  return { role, content, sourceNodeIds: [], slot: 'relative' };
}

describe('roleSortRank', () => {
  it('sorts user, assistant, then system', () => {
    expect(
      ['system', 'assistant', 'user'].sort(
        (a, b) =>
          roleSortRank(a as PromptMessage['role']) -
          roleSortRank(b as PromptMessage['role']),
      ),
    ).toEqual(['user', 'assistant', 'system']);
  });
});

describe('insertInChatMessages', () => {
  it('inserts depth 0 after latest message', () => {
    const history = [msg('user', 'old'), msg('assistant', 'latest')];
    const insertion = createInChatPrompt(msg('system', 'after latest'), {
      depth: 0,
      order: 100,
    });

    const result = insertInChatMessages(history, [insertion]);

    expect(result.messages.map((item) => item.content)).toEqual([
      'old',
      'latest',
      'after latest',
    ]);
    expect(result.trace[0]).toMatchObject({ depth: 0, insertIndex: 2 });
  });

  it('inserts depth 1 before latest message', () => {
    const history = [msg('user', 'old'), msg('assistant', 'latest')];
    const insertion = createInChatPrompt(msg('system', 'before latest'), {
      depth: 1,
      order: 100,
    });

    const result = insertInChatMessages(history, [insertion]);

    expect(result.messages.map((item) => item.content)).toEqual([
      'old',
      'before latest',
      'latest',
    ]);
    expect(result.trace[0]).toMatchObject({ depth: 1, insertIndex: 1 });
  });

  it('inserts depth 2 before the second-latest message', () => {
    const history = [
      msg('user', 'm1'),
      msg('assistant', 'm2'),
      msg('user', 'm3'),
    ];
    const insertion = createInChatPrompt(msg('system', 'before m2'), {
      depth: 2,
      order: 100,
    });

    const result = insertInChatMessages(history, [insertion]);

    expect(result.messages.map((item) => item.content)).toEqual([
      'm1',
      'before m2',
      'm2',
      'm3',
    ]);
    expect(result.trace[0]).toMatchObject({ depth: 2, insertIndex: 1 });
  });

  it('sorts same-depth insertions by role rank then order', () => {
    const history = [msg('user', 'latest')];
    const insertions = [
      createInChatPrompt(msg('system', 'system 10'), {
        depth: 0,
        order: 10,
      }),
      createInChatPrompt(msg('user', 'user 20'), {
        depth: 0,
        order: 20,
      }),
      createInChatPrompt(msg('assistant', 'assistant 5'), {
        depth: 0,
        order: 5,
      }),
      createInChatPrompt(msg('user', 'user 1'), {
        depth: 0,
        order: 1,
      }),
    ];

    const result = insertInChatMessages(history, insertions);

    expect(result.messages.map((item) => item.content)).toEqual([
      'latest',
      'user 1',
      'user 20',
      'assistant 5',
      'system 10',
    ]);
  });

  it('clamps depth larger than history length to beginning', () => {
    const history = [msg('user', 'only')];
    const insertion = createInChatPrompt(msg('system', 'at start'), {
      depth: 99,
      order: 1,
    });

    const result = insertInChatMessages(history, [insertion]);

    expect(result.messages.map((item) => item.content)).toEqual([
      'at start',
      'only',
    ]);
    expect(result.trace[0]).toMatchObject({ depth: 99, insertIndex: 0 });
  });

  it('createInChatPrompt clones message and forces slot in-chat', () => {
    const original: PromptMessage = {
      role: 'system',
      content: 'injected',
      sourceNodeIds: ['n1'],
      slot: 'relative',
    };
    const result = createInChatPrompt(original, { depth: 2, order: 50 });

    expect(result.message).not.toBe(original);
    expect(result.message.slot).toBe('in-chat');
    expect(result.message.content).toBe('injected');
    expect(result.message.role).toBe('system');
    expect(result.depth).toBe(2);
    expect(result.order).toBe(50);
    expect(result.role).toBe('system');
  });
});
