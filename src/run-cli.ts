import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createDefaultRuntimeState } from './macro.js';
import { parsePreset } from './parser.js';
import { createOpenAICompatibleProvider } from './provider.js';
import { selectPromptOrderProfile } from './profile.js';
import { runPresetAgentTurn } from './runtime.js';
import type { ChatCompletionProvider, RawPreset } from './types.js';

export type RunCliArgs = {
  preset: string;
  profile?: number;
  out: string;
  latestUserMessage: string;
  userName: string;
  charName: string;
  model: string;
  mockResponse?: string;
  endpoint?: string;
  apiKey?: string;
};

function required(values: Record<string, string | undefined>, key: string): void {
  if (values[key] === undefined) {
    throw new Error(`Missing required argument: --${key}`);
  }
}

function parseArgs(argv: string[]): RunCliArgs {
  if (argv.length % 2 !== 0) {
    throw new Error(
      `Invalid CLI arguments: expected --key value pairs, got ${argv.length} argument(s): ${argv.join(' ')}`,
    );
  }

  const raw: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) {
    const rawKey = argv[i]!;
    const value = argv[i + 1]!;
    if (!rawKey.startsWith('--')) {
      throw new Error(
        `Invalid CLI argument: "${rawKey}" is not a flag (expected --key value format)`,
      );
    }
    raw[rawKey.slice(2)] = value;
  }

  required(raw, 'preset');
  required(raw, 'out');
  required(raw, 'model');

  let profile: number | undefined;
  if (raw.profile !== undefined) {
    const num = Number(raw.profile);
    if (raw.profile.trim().length === 0 || !Number.isFinite(num) || !Number.isInteger(num)) {
      throw new Error(
        `Invalid --profile value: "${raw.profile}": expected a finite integer`,
      );
    }
    profile = num;
  }

  // raw values are string | undefined; required() ensures they exist at runtime.
  const args: Record<string, unknown> = {
    preset: raw.preset,
    profile,
    out: raw.out,
    latestUserMessage: raw['latest-user-message'] ?? '',
    userName: raw.user ?? 'User',
    charName: raw.char ?? 'Assistant',
    model: raw.model,
    mockResponse: raw['mock-response'],
    endpoint: raw.endpoint,
    apiKey: raw['api-key'],
  };

  return args as unknown as RunCliArgs;
}

function createProvider(args: RunCliArgs): ChatCompletionProvider {
  if (args.mockResponse !== undefined) {
    return {
      name: 'mock-provider',
      async complete(request) {
        return {
          id: 'mock-response',
          model: request.model,
          text: args.mockResponse!,
          raw: { mock: true },
        };
      },
    };
  }

  if (!args.endpoint) {
    throw new Error('Missing required argument: --endpoint when --mock-response is absent');
  }

  return createOpenAICompatibleProvider({
    endpoint: args.endpoint,
    apiKey: args.apiKey,
  });
}

export async function main(argv: string[]): Promise<void> {
  const args = parseArgs(argv);

  const presetPath = resolve(process.cwd(), args.preset);
  const raw = JSON.parse(readFileSync(presetPath, 'utf8')) as RawPreset;
  const bundle = parsePreset(raw, { sourcePath: args.preset });
  const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
    characterId: args.profile,
  });
  const runtimeState = createDefaultRuntimeState({
    latestUserMessage: args.latestUserMessage,
    userName: args.userName,
    charName: args.charName,
  });

  const result = await runPresetAgentTurn({
    bundle,
    profile,
    runtimeState,
    provider: createProvider(args),
    providerOptions: { model: args.model },
    historyMessages: args.latestUserMessage
      ? [
          {
            role: 'user',
            content: args.latestUserMessage,
            sourceNodeIds: ['cli:latest-user-message'],
            slot: 'relative',
          },
        ]
      : [],
  });

  const outPath = resolve(process.cwd(), args.out);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
