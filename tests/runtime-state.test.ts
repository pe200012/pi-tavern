import { describe, expect, it } from 'vitest';
import { createDefaultRuntimeState } from '../src/macro.js';
import { applyVariablePatches } from '../src/runtime-state.js';
import type { VariablePatch } from '../src/types.js';

describe('applyVariablePatches', () => {
  it('applies local and global variable patches immutably', () => {
    const state = createDefaultRuntimeState({
      variables: {
        local: { mood: 'tense' },
        global: { arc: 'one' },
        outlets: { facts: 'kept' },
      },
    });
    const patches: VariablePatch[] = [
      { raw: '{{setvar::mood::calm}}', scope: 'local', key: 'mood', value: 'calm' },
      { raw: '{{setglobalvar::arc::two}}', scope: 'global', key: 'arc', value: 'two' },
    ];

    const next = applyVariablePatches(state, patches);

    expect(next.variables.local.mood).toBe('calm');
    expect(next.variables.global.arc).toBe('two');
    expect(next.variables.outlets.facts).toBe('kept');
    expect(state.variables.local.mood).toBe('tense');
    expect(state.variables.global.arc).toBe('one');
  });
});
