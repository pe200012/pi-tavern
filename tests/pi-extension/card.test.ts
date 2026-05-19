import { describe, expect, it } from 'vitest';
import { buildCardRuntimeInput, toPromptHistoryMessages } from '../../.pi/extensions/preset2agent/card.js';

describe('preset2agent extension card helpers', () => {
  it('builds dynamic slots, first message history, and world info entries from Seraphina card', () => {
    const result = buildCardRuntimeInput({
      cardPath: 'default_Seraphina.png',
      userName: 'User',
      charName: 'Seraphina',
      nextUserMessage: 'We entered Eldoria and found the glade.',
      existingHistory: [],
      cwd: process.cwd(),
    });

    expect(result.dynamicSlots.charDescription).toContain("[Seraphina's Personality=");
    expect(result.historyMessages[0]!.role).toBe('assistant');
    expect(result.historyMessages[0]!.content).toContain('You wake with a start');
    expect(result.historyMessages.at(-1)).toMatchObject({ role: 'user', content: 'We entered Eldoria and found the glade.' });
    expect(result.worldInfo!.entries.map((entry) => entry.title)).toEqual(['eldoria', 'shadowfang', 'glade', 'power']);
  });

  it('converts simple history to PromptMessage history with LF line endings', () => {
    expect(toPromptHistoryMessages([{ role: 'user', content: 'a\r\nb' }])).toEqual([
      { role: 'user', content: 'a\nb', sourceNodeIds: ['extension:history:0'], slot: 'relative' },
    ]);
  });
});
