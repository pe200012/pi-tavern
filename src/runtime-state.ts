import type { RuntimeState, VariablePatch } from './types.js';

export function applyVariablePatches(
  state: RuntimeState,
  patches: VariablePatch[],
): RuntimeState {
  const next: RuntimeState = structuredClone(state);

  for (const patch of patches) {
    if (patch.scope === 'global') {
      next.variables.global[patch.key] = patch.value;
    } else {
      next.variables.local[patch.key] = patch.value;
    }
  }

  return next;
}
