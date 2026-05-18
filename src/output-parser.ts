import type {
  ActionOption,
  OutputParseResult,
  StatusBlockParse,
  VariablePatch,
} from './types.js';

const STATUS_BLOCK_RE =
  /<(?<tag>StatusBlock|status)>\s*(?<content>[\s\S]*?)\s*<\/\k<tag>>/giu;
const VARIABLE_PATCH_RE =
  /\{\{(?<kind>setvar|setglobalvar)::(?<key>[^:}]+)::(?<value>(?:(?!\}\})[\s\S])*)\}\}/gu;
const ACTION_HEADING_RE = /^(?:行动选项|可选行动|选择|Choices?)[:：]?\s*$/iu;
const NUMBERED_OPTION_RE = /^(?<index>\d+)[.)、]\s*(?<label>.+)$/u;
const BULLET_OPTION_RE = /^[-*]\s*(?<label>.+)$/u;

export function parseOutput(text: string): OutputParseResult {
  return {
    text,
    statusBlocks: extractStatusBlocks(text),
    actionOptions: extractActionOptions(text),
    variablePatches: extractVariablePatches(text),
  };
}

export function extractStatusBlocks(text: string): StatusBlockParse[] {
  return [...text.matchAll(STATUS_BLOCK_RE)].map((match) => {
    const raw = match[0];
    const tag = match.groups?.tag ?? 'StatusBlock';
    const content = (match.groups?.content ?? '').trim();
    const start = match.index ?? 0;
    return {
      tag,
      raw,
      content,
      start,
      end: start + raw.length,
    };
  });
}

export function extractVariablePatches(text: string): VariablePatch[] {
  return [...text.matchAll(VARIABLE_PATCH_RE)].map((match) => {
    const kind = match.groups?.kind ?? 'setvar';
    return {
      raw: match[0],
      scope: kind === 'setglobalvar' ? 'global' : 'local',
      key: match.groups?.key ?? '',
      value: match.groups?.value ?? '',
    };
  });
}

export function extractActionOptions(text: string): ActionOption[] {
  const lines = text.split(/\r?\n/u);
  const options: ActionOption[] = [];
  let collecting = false;
  let hasCollectedOption = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      if (hasCollectedOption) break;
      // allow blank lines after heading before the first option
      continue;
    }

    if (ACTION_HEADING_RE.test(trimmed)) {
      collecting = true;
      hasCollectedOption = false;
      continue;
    }

    if (!collecting) continue;

    const numbered = NUMBERED_OPTION_RE.exec(trimmed);
    if (numbered?.groups?.label) {
      options.push({
        raw: trimmed,
        index: Number(numbered.groups.index),
        label: numbered.groups.label.trim(),
      });
      hasCollectedOption = true;
      continue;
    }

    const bullet = BULLET_OPTION_RE.exec(trimmed);
    if (bullet?.groups?.label) {
      options.push({
        raw: trimmed,
        label: bullet.groups.label.trim(),
      });
      hasCollectedOption = true;
      continue;
    }

    break;
  }

  return options;
}
