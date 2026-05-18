import type { RegexScriptTrace, RuntimeHook } from './types.js';

export function summarizeRegexScripts(hooks: RuntimeHook[]): RegexScriptTrace[] {
  return hooks
    .filter((hook) => hook.kind === 'regex-script')
    .map((hook) => ({
      id: hook.id,
      name: hook.name,
      enabled: hook.enabled,
      placement: [...hook.placement],
      promptOnly: hook.promptOnly,
      markdownOnly: hook.markdownOnly,
      findRegexLength: hook.raw.findRegex?.length ?? 0,
      replaceStringLength: hook.raw.replaceString?.length ?? 0,
    }));
}
