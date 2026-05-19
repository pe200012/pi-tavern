import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXTENSION_CONFIG,
  assertFiniteInteger,
  assertNonEmptyText,
  mergeGenerateStoryParams,
  resolveProjectPath,
} from '../../.pi/extensions/preset2agent/config.js';
import type { GenerateStoryParams } from '../../.pi/extensions/preset2agent/types.js';

describe('preset2agent extension config', () => {
  it('ships Seraphina audit defaults', () => {
    expect(DEFAULT_EXTENSION_CONFIG).toMatchObject({
      presetPath: '夏瑾 双鱼座 Beta 0.40.json',
      cardPath: 'default_Seraphina.png',
      profile: 100001,
      userName: 'User',
      charName: 'Seraphina',
      defaultProvider: { mode: 'currentPiModel' },
      output: { returnMode: 'story', includeTraceSummary: true, persistState: true },
    });
  });

  it('merges tool params over config defaults', () => {
    const params: GenerateStoryParams = {
      nextUserMessage: 'Continue from the glade.',
      userName: 'Reader',
      provider: { mode: 'openaiCompatible', endpoint: 'http://127.0.0.1:8020/v1/chat/completions', model: 'audit-model' },
      persistState: false,
    };

    const resolved = mergeGenerateStoryParams(DEFAULT_EXTENSION_CONFIG, params);

    expect(resolved.nextUserMessage).toBe('Continue from the glade.');
    expect(resolved.userName).toBe('Reader');
    expect(resolved.charName).toBe('Seraphina');
    expect(resolved.provider).toEqual(params.provider);
    expect(resolved.persistState).toBe(false);
    expect(resolved.returnMode).toBe('story');
  });

  it('resolves relative project paths from cwd', () => {
    expect(resolveProjectPath('/repo/project', 'default_Seraphina.png')).toBe('/repo/project/default_Seraphina.png');
    expect(resolveProjectPath('/repo/project', '/tmp/card.png')).toBe('/tmp/card.png');
  });

  it('validates finite integer profile values, non-empty messages, and provider fields', () => {
    expect(() => assertFiniteInteger('profile', 100001)).not.toThrow();
    expect(() => assertFiniteInteger('profile', 1.5)).toThrow('Invalid profile: expected a finite integer');
    expect(() => assertNonEmptyText('nextUserMessage', '  hi  ')).not.toThrow();
    expect(() => assertNonEmptyText('nextUserMessage', '   ')).toThrow('Invalid nextUserMessage: expected non-empty text');
    expect(() => mergeGenerateStoryParams(DEFAULT_EXTENSION_CONFIG, {
      nextUserMessage: 'hi',
      provider: { mode: 'openaiCompatible', endpoint: 'ftp://bad', model: 'audit-model' },
    })).toThrow('Invalid openaiCompatible.endpoint: expected absolute HTTP(S) URL');
  });
});
