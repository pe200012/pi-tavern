import type {
  HelperScriptHook,
  JsonObject,
  ModelSettings,
  PresetBundle,
  PresetMeta,
  PromptInjection,
  PromptNode,
  PromptOrderEntry,
  PromptOrderProfile,
  PromptRegistry,
  RawExtensions,
  RawHelperScript,
  RawPreset,
  RawPrompt,
  RawPromptOrderProfile,
  RawRegexScript,
  RegexScriptHook,
  RegistryDiagnostic,
  RuntimeHook,
} from './types.js';

export type ParsePresetOptions = {
  sourcePath: string;
};

export function parsePreset(
  raw: RawPreset,
  options: ParsePresetOptions,
): PresetBundle {
  const prompts = raw.prompts ?? [];
  const nodes = prompts.map((prompt, index) => toPromptNode(prompt, index));

  return {
    meta: toPresetMeta(options.sourcePath),
    modelSettings: toModelSettings(raw),
    promptRegistry: toPromptRegistry(nodes),
    promptOrderProfiles: (raw.prompt_order ?? []).map(toPromptOrderProfile),
    runtimeHooks: toRuntimeHooks(raw.extensions),
    extensionState: (raw.extensions ?? {}) as JsonObject,
  };
}

function toPresetMeta(sourcePath: string): PresetMeta {
  return {
    name: sourcePath.replace(/\.json$/u, ''),
    sourcePath,
  };
}

function toModelSettings(raw: RawPreset): ModelSettings {
  return {
    temperature: raw.temperature,
    topP: raw.top_p,
    topK: raw.top_k,
    maxContextTokens: raw.openai_max_context,
    maxOutputTokens: raw.openai_max_tokens,
  };
}

function toPromptNode(prompt: RawPrompt, sourceIndex: number): PromptNode {
  const identifier =
    prompt.identifier ?? `__missing_identifier_${sourceIndex}`;
  const position = prompt.injection_position ?? 0;
  const depth = prompt.injection_depth ?? 0;
  const order = prompt.injection_order ?? 0;
  const injection: PromptInjection =
    position === 1
      ? { mode: 'in-chat', position: 1, depth, order }
      : { mode: 'relative', position: 0, depth, order };

  return {
    id: identifier,
    sourceIndex,
    name: prompt.name ?? identifier,
    identifier,
    role: prompt.role ?? 'system',
    content: prompt.content ?? '',
    enabled: prompt.enabled,
    marker: prompt.marker ?? false,
    systemPrompt: prompt.system_prompt ?? false,
    forbidOverrides: prompt.forbid_overrides ?? false,
    injection,
    tags: inferTags(prompt.name ?? ''),
    source: 'preset-prompt',
    raw: prompt,
  };
}

function inferTags(name: string): string[] {
  const tags: string[] = [];
  const match = name.match(/^\p{Extended_Pictographic}/u);
  if (match?.[0]) tags.push(match[0]);
  if (/World Info/u.test(name)) tags.push('world-info-slot');
  if (/Chat History/u.test(name)) tags.push('chat-history-slot');
  if (/Char/u.test(name)) tags.push('character-slot');
  return tags;
}

function toPromptRegistry(nodes: PromptNode[]): PromptRegistry {
  const byIdentifier: Record<string, PromptNode[]> = {};
  for (const node of nodes) {
    const bucket = byIdentifier[node.identifier] ?? [];
    bucket.push(node);
    byIdentifier[node.identifier] = bucket;
  }

  const diagnostics: RegistryDiagnostic[] = Object.entries(byIdentifier)
    .filter(([, matches]) => matches.length > 1)
    .map(([identifier, matches]) => ({
      kind: 'duplicate-identifier' as const,
      identifier,
      sourceIndexes: matches.map((node) => node.sourceIndex),
    }));

  return { all: nodes, byIdentifier, diagnostics };
}

function toPromptOrderProfile(
  profile: RawPromptOrderProfile,
): PromptOrderProfile {
  const entries: PromptOrderEntry[] = (profile.order ?? [])
    .flatMap((entry, sourceIndex) => {
      if (typeof entry.identifier !== 'string') return [];
      return [
        {
          identifier: entry.identifier,
          enabled: entry.enabled ?? false,
          sourceIndex,
        },
      ];
    });

  return {
    characterId: profile.character_id ?? 0,
    entries,
  };
}

function toRuntimeHooks(
  extensions: RawExtensions | undefined,
): RuntimeHook[] {
  const regexHooks = (extensions?.regex_scripts ?? []).map(
    toRegexScriptHook,
  );
  const helperHooks = (extensions?.tavern_helper?.scripts ?? []).map(
    toHelperScriptHook,
  );
  return [...regexHooks, ...helperHooks];
}

function toRegexScriptHook(
  script: RawRegexScript,
  index: number,
): RegexScriptHook {
  return {
    kind: 'regex-script',
    id: script.id ?? `regex_${index}`,
    name: script.scriptName ?? `Regex Script ${index}`,
    enabled: !(script.disabled ?? false),
    placement: script.placement ?? [],
    promptOnly: script.promptOnly ?? false,
    markdownOnly: script.markdownOnly ?? false,
    raw: script,
  };
}

function toHelperScriptHook(
  script: RawHelperScript,
  index: number,
): HelperScriptHook {
  return {
    kind: 'helper-script',
    id: script.id ?? `helper_${index}`,
    name: script.name ?? `Helper Script ${index}`,
    enabled: script.enabled ?? false,
    scriptType: script.type ?? 'script',
    contentLength: script.content?.length ?? 0,
    raw: script,
  };
}
