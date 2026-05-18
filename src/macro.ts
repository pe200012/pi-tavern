import type {
  MacroTrace,
  PromptId,
  RuntimeState,
  VariableStore,
} from './types.js';

// ── public types ────────────────────────────────────────────────

export type CreateRuntimeStateOptions = {
  variables?: Partial<VariableStore>;
  latestUserMessage?: string;
  userName?: string;
  charName?: string;
  seed?: number;
};

export type RenderMacrosInput = {
  nodeId: PromptId;
  text: string;
  state: RuntimeState;
};

export type RenderMacrosOutput = {
  renderedText: string;
  trace: MacroTrace[];
};

// ── default runtime state ───────────────────────────────────────

export function createDefaultRuntimeState(
  options?: CreateRuntimeStateOptions,
): RuntimeState {
  return {
    variables: {
      local: { ...(options?.variables?.local ?? {}) },
      global: { ...(options?.variables?.global ?? {}) },
      outlets: { ...(options?.variables?.outlets ?? {}) },
    },
    latestUserMessage: options?.latestUserMessage ?? '',
    userName: options?.userName ?? 'User',
    charName: options?.charName ?? 'Assistant',
    seed: options?.seed ?? 1,
  };
}

// ── deterministic PRNG ──────────────────────────────────────────

function createRng(seed: number): () => number {
  // xorshift32 — fast, deterministic, no float edge cases
  let state = (seed | 0) >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296; // [0, 1)
  };
}

// ── macro rendering ─────────────────────────────────────────────

const MACRO_RE = /\{\{([\s\S]*?)\}\}/gu;

export function renderMacros(input: RenderMacrosInput): RenderMacrosOutput {
  // Deep-clone state so the caller's object is never mutated.
  const state: RuntimeState = {
    variables: {
      local: { ...input.state.variables.local },
      global: { ...input.state.variables.global },
      outlets: { ...input.state.variables.outlets },
    },
    latestUserMessage: input.state.latestUserMessage,
    userName: input.state.userName,
    charName: input.state.charName,
    seed: input.state.seed,
  };

  const rng = createRng(state.seed);
  const trace: MacroTrace[] = [];
  let needsTrim = false;

  const renderedText = input.text.replace(
    MACRO_RE,
    (_fullMatch: string, body: string): string => {
      const entry: MacroTrace = {
        nodeId: input.nodeId,
        macro: _fullMatch,
        operation: 'unknown',
      };

      // ── comment ──
      if (body.startsWith('//')) {
        entry.operation = 'comment';
        trace.push(entry);
        return '';
      }

      // ── trim ──
      if (body === 'trim') {
        entry.operation = 'trim';
        trace.push(entry);
        needsTrim = true;
        return '';
      }

      // ── structured macros (setvar / getvar / random / outlet / template) ──
      const parts = body.split('::');
      const op = parts[0]!;

      switch (op) {
        case 'setvar': {
          const key = parts[1] ?? '';
          const value = parts.slice(2).join('::');
          entry.operation = 'setvar';
          entry.key = key;
          entry.valueBefore =
            key in state.variables.local
              ? state.variables.local[key]
              : undefined;
          state.variables.local[key] = value;
          entry.valueAfter = value;
          trace.push(entry);
          return '';
        }

        case 'getvar': {
          const key = parts[1] ?? '';
          const value = state.variables.local[key] ?? '';
          entry.operation = 'getvar';
          entry.key = key;
          entry.renderedText = value;
          trace.push(entry);
          return value;
        }

        case 'random': {
          const choices = (parts[1] ?? '').split(',');
          const index = Math.floor(rng() * choices.length);
          const chosen = choices[index] ?? '';
          entry.operation = 'random';
          entry.renderedText = chosen;
          trace.push(entry);
          return chosen;
        }

        case 'outlet': {
          const name = parts[1] ?? '';
          const value = state.variables.outlets[name] ?? '';
          entry.operation = 'outlet';
          entry.key = name;
          entry.renderedText = value;
          trace.push(entry);
          return value;
        }

        case 'user': {
          entry.operation = 'template';
          entry.renderedText = state.userName;
          trace.push(entry);
          return state.userName;
        }

        case 'char': {
          entry.operation = 'template';
          entry.renderedText = state.charName;
          trace.push(entry);
          return state.charName;
        }

        case 'lastusermessage': {
          entry.operation = 'template';
          entry.renderedText = state.latestUserMessage;
          trace.push(entry);
          return state.latestUserMessage;
        }

        default: {
          // Unknown macro — preserve original text verbatim.
          entry.renderedText = _fullMatch;
          trace.push(entry);
          return _fullMatch;
        }
      }
    },
  );

  return {
    renderedText: needsTrim ? renderedText.trim() : renderedText,
    trace,
  };
}
