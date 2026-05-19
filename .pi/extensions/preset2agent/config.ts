import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import type {
  GenerateStoryParams,
  Preset2AgentExtensionConfig,
  ProviderOverride,
  ResolvedGenerateStoryParams,
} from './types.js';

export const DEFAULT_EXTENSION_CONFIG = JSON.parse(
  readFileSync(new URL('./config.json', import.meta.url), 'utf8'),
) as Preset2AgentExtensionConfig;

export function resolveProjectPath(cwd: string, path: string): string {
  return isAbsolute(path) ? path : resolve(cwd, path);
}

export function assertFiniteInteger(name: string, value: number | undefined): void {
  if (value === undefined) return;
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new Error(`Invalid ${name}: expected a finite integer`);
  }
}

export function assertNonEmptyText(name: string, value: string): void {
  if (value.trim().length === 0) {
    throw new Error(`Invalid ${name}: expected non-empty text`);
  }
}

export function assertProviderOverride(provider: ProviderOverride): void {
  if (provider.mode === 'piModel') {
    assertNonEmptyText('piModel.provider', provider.provider);
    assertNonEmptyText('piModel.model', provider.model);
  }

  if (provider.mode === 'openaiCompatible') {
    assertNonEmptyText('openaiCompatible.model', provider.model);
    try {
      const url = new URL(provider.endpoint);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error('bad protocol');
      }
    } catch {
      throw new Error('Invalid openaiCompatible.endpoint: expected absolute HTTP(S) URL');
    }
  }
}

export function readExtensionConfig(path?: string): Preset2AgentExtensionConfig {
  if (!path) return DEFAULT_EXTENSION_CONFIG;
  return JSON.parse(readFileSync(path, 'utf8')) as Preset2AgentExtensionConfig;
}

export function mergeGenerateStoryParams(
  config: Preset2AgentExtensionConfig,
  params: GenerateStoryParams,
): ResolvedGenerateStoryParams {
  assertNonEmptyText('nextUserMessage', params.nextUserMessage);
  const profile = params.profile ?? config.profile;
  assertFiniteInteger('profile', profile);
  const provider = params.provider ?? config.defaultProvider ?? { mode: 'currentPiModel' };
  assertProviderOverride(provider);

  return {
    nextUserMessage: params.nextUserMessage,
    presetPath: params.presetPath ?? config.presetPath,
    cardPath: params.cardPath ?? config.cardPath,
    profile,
    userName: params.userName ?? config.userName,
    charName: params.charName ?? config.charName,
    provider,
    returnMode: params.returnMode ?? config.output.returnMode,
    includeTraceSummary: config.output.includeTraceSummary,
    persistState: params.persistState ?? config.output.persistState,
    resetState: params.resetState ?? false,
    historyMessages: params.historyMessages,
    variables: params.variables,
    worldInfoScanText: params.worldInfoScanText ?? [],
  };
}
