import { createOpenAICompatibleProvider } from '../../../src/provider.js';
import type { ChatCompletionProvider, ProviderRequest, ProviderResponse } from '../../../src/types.js';
import type { ProviderOverride } from './types.js';

export type PiModelLike = {
  id: string;
  provider: string;
  api?: string;
};

export type ModelRegistryLike = {
  find(provider: string, model: string): PiModelLike | undefined;
  getApiKeyAndHeaders(model: PiModelLike): Promise<
    | { ok: true; apiKey?: string; headers?: Record<string, string> }
    | { ok: false; error: string }
  >;
};

type PiTextContent = { type: 'text'; text: string };
type PiUserMessage = { role: 'user'; content: PiTextContent[]; timestamp: number };
type PiAssistantMessage = {
  role: 'assistant';
  content: PiTextContent[];
  api: string;
  provider: string;
  model: string;
  usage: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    totalTokens: number;
    cost: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
  };
  stopReason: 'stop';
  timestamp: number;
};

type PiContext = {
  systemPrompt?: string;
  messages: Array<PiUserMessage | PiAssistantMessage>;
};

export function resolveApiKey(input: { apiKey?: string; apiKeyEnv?: string }): string | undefined {
  if (input.apiKey) return input.apiKey;
  if (input.apiKeyEnv) return process.env[input.apiKeyEnv];
  return undefined;
}

export function getProviderModelLabel(provider: ProviderOverride): string {
  if (provider.mode === 'currentPiModel') return 'current-pi-model';
  if (provider.mode === 'piModel') return `${provider.provider}/${provider.model}`;
  return provider.model;
}

export function createOpenAIProviderFromOverride(
  provider: Extract<ProviderOverride, { mode: 'openaiCompatible' }>,
  fetchImpl?: typeof fetch,
): ChatCompletionProvider {
  return createOpenAICompatibleProvider({
    endpoint: provider.endpoint,
    apiKey: resolveApiKey(provider),
    fetchImpl,
  });
}

function textContent(text: string): PiTextContent[] {
  return [{ type: 'text', text }];
}

function emptyUsage(): PiAssistantMessage['usage'] {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}

export function toPiContext(request: ProviderRequest, model: PiModelLike, timestamp = Date.now()): PiContext {
  const systemParts: string[] = [];
  const messages: PiContext['messages'] = [];

  for (const message of request.messages) {
    if (message.role === 'system') {
      systemParts.push(message.content);
    } else if (message.role === 'user') {
      messages.push({ role: 'user', content: textContent(message.content), timestamp });
    } else {
      messages.push({
        role: 'assistant',
        content: textContent(message.content),
        api: model.api ?? 'openai-completions',
        provider: model.provider,
        model: model.id,
        usage: emptyUsage(),
        stopReason: 'stop',
        timestamp,
      });
    }
  }

  return {
    systemPrompt: systemParts.length > 0 ? systemParts.join('\n\n') : undefined,
    messages,
  };
}

export function createPiModelProvider(input: {
  model: PiModelLike;
  modelRegistry: ModelRegistryLike;
  signal?: AbortSignal;
}): ChatCompletionProvider {
  return {
    name: 'pi-model',
    async complete(request: ProviderRequest): Promise<ProviderResponse> {
      const { complete } = await import('@earendil-works/pi-ai');

      const auth = await input.modelRegistry.getApiKeyAndHeaders(input.model);
      if (!auth.ok || !auth.apiKey) {
        throw new Error(auth.ok ? `No API key for ${input.model.provider}/${input.model.id}` : auth.error);
      }

      const response = await complete(
        input.model,
        toPiContext(request, input.model),
        { apiKey: auth.apiKey, headers: auth.headers, signal: input.signal },
      );

      if (response.stopReason === 'aborted') {
        throw new Error('Preset2Agent generation aborted');
      }

      const text = response.content
        .filter((content): content is { type: 'text'; text: string } => content.type === 'text')
        .map((content) => content.text)
        .join('\n');

      return {
        id: `pi-${Date.now()}`,
        model: `${input.model.provider}/${input.model.id}`,
        text,
        raw: { stopReason: response.stopReason, content: response.content },
      };
    },
  };
}

export function resolvePiModelProvider(input: {
  provider: Extract<ProviderOverride, { mode: 'currentPiModel' | 'piModel' }>;
  currentModel?: PiModelLike;
  modelRegistry: ModelRegistryLike;
  signal?: AbortSignal;
}): ChatCompletionProvider {
  const model = input.provider.mode === 'currentPiModel'
    ? input.currentModel
    : input.modelRegistry.find(input.provider.provider, input.provider.model);

  if (!model) {
    throw new Error(
      input.provider.mode === 'currentPiModel'
        ? 'No Pi model selected for preset2agent generation'
        : `Pi model not found: ${input.provider.provider}/${input.provider.model}`,
    );
  }

  return createPiModelProvider({ model, modelRegistry: input.modelRegistry, signal: input.signal });
}
