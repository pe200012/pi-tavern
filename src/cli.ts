import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createDefaultRuntimeState } from './macro.js';
import { parsePreset } from './parser.js';
import { selectPromptOrderProfile } from './profile.js';
import { renderPromptPlan } from './render.js';
import { createTraceArtifact, serializeTraceArtifact } from './trace.js';
import type { DynamicPromptSlots, RawPreset } from './types.js';

export type CliArgs = {
  preset: string;
  profile?: number;
  out: string;
  latestUserMessage: string;
  userName: string;
  charName: string;
  traceOut?: string;
};

function required(values: Record<string, string | undefined>, key: string): void {
  if (values[key] === undefined) {
    throw new Error(`Missing required argument: --${key}`);
  }
}

function parseArgs(argv: string[]): CliArgs {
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

  let profile: number | undefined;
  if (raw.profile !== undefined) {
    const num = Number(raw.profile);
    if (isNaN(num)) {
      throw new Error(
        `Invalid --profile value: "${raw.profile}" is not a number`,
      );
    }
    profile = num;
  }

  // Map raw CLI keys to typed CliArgs fields.
  const args: Record<string, unknown> = {
    preset: raw.preset,
    profile,
    out: raw.out,
    latestUserMessage: raw['latest-user-message'] ?? '',
    userName: raw.user ?? 'User',
    charName: raw.char ?? 'Assistant',
    traceOut: raw['trace-out'],
  };

  return args as unknown as CliArgs;
}

export function main(argv: string[]): void {
  const args = parseArgs(argv);

  // Resolve preset path from cwd.
  const presetPath = resolve(process.cwd(), args.preset);

  // Read raw JSON as RawPreset.
  const raw = JSON.parse(readFileSync(presetPath, 'utf8')) as RawPreset;

  // Parse preset.
  const bundle = parsePreset(raw, { sourcePath: args.preset });

  // Select prompt order profile.
  const profile = selectPromptOrderProfile(bundle.promptOrderProfiles, {
    characterId: args.profile,
  });

  // Create default runtime state.
  const runtimeState = createDefaultRuntimeState({
    latestUserMessage: args.latestUserMessage,
    userName: args.userName,
    charName: args.charName,
  });

  // Dynamic slots (empty for CLI export).
  const dynamicSlots: DynamicPromptSlots = {};

  // Render prompt plan.
  const plan = renderPromptPlan({
    bundle,
    profile,
    dynamicSlots,
    runtimeState,
    generationType: 'normal',
  });

  // Write pretty JSON with trailing newline.
  const outPath = resolve(process.cwd(), args.out);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(plan, null, 2) + '\n', 'utf8');

  // Write trace artifact if requested.
  if (args.traceOut !== undefined) {
    const traceOutPath = resolve(process.cwd(), args.traceOut);
    mkdirSync(dirname(traceOutPath), { recursive: true });
    writeFileSync(
      traceOutPath,
      serializeTraceArtifact(createTraceArtifact(plan)),
      'utf8',
    );
  }
}

main(process.argv.slice(2));
