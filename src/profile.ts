import type {
  ActivePromptNode,
  PromptOrderProfile,
  PromptRegistry,
} from './types.js';

export type SelectPromptOrderProfileOptions = {
  characterId?: number;
};

export function selectPromptOrderProfile(
  profiles: PromptOrderProfile[],
  options?: SelectPromptOrderProfileOptions,
): PromptOrderProfile {
  if (profiles.length === 0) {
    throw new Error('Preset contains no prompt_order profiles.');
  }

  if (options?.characterId !== undefined) {
    const match = profiles.find(
      (p) => p.characterId === options.characterId,
    );
    if (match !== undefined) return match;
    throw new Error(
      `Prompt order profile ${options.characterId} was not found.`,
    );
  }

  const nonDefault = profiles.filter((p) => p.characterId !== 100000);
  const candidates = nonDefault.length > 0 ? nonDefault : profiles;
  const sortedCandidates = [...candidates].sort(
    (a, b) => b.entries.length - a.entries.length,
  );
  return sortedCandidates[0]!;
}

export function resolveActiveNodes(
  registry: PromptRegistry,
  profile: PromptOrderProfile,
): ActivePromptNode[] {
  const result: ActivePromptNode[] = [];

  for (const [index, entry] of profile.entries.entries()) {
    if (!entry.enabled) continue;

    const candidates = registry.byIdentifier[entry.identifier];
    if (!candidates || candidates.length === 0) continue;

    const node = candidates[0]!;
    const diagnostics: string[] = [];
    if (candidates.length > 1) {
      diagnostics.push('duplicate-identifier');
    }

    result.push({
      node,
      orderIndex: index,
      enabledBy: 'prompt_order',
      diagnostics,
    });
  }

  return result;
}
