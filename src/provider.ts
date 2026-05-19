import type {
  ChatCompletionProvider,
  ProviderRequest,
  ProviderResponse,
  ProviderUsage,
} from './types.js';

export type OpenAICompatibleProviderOptions = {
  name?: string;
  endpoint: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
};

type OpenAIChatCompletionResponse = {
  id?: string;
  model?: string;
  choices?: Array<{ message?: { content?: string }; text?: string }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
};

function mapUsage(usage: OpenAIChatCompletionResponse['usage']): ProviderUsage | undefined {
  if (!usage) return undefined;
  return {
    promptTokens: usage.prompt_tokens,
    completionTokens: usage.completion_tokens,
    totalTokens: usage.total_tokens,
  };
}

export function createOpenAICompatibleProvider(
  options: OpenAICompatibleProviderOptions,
): ChatCompletionProvider {
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    name: options.name ?? 'openai-compatible',
    async complete(request: ProviderRequest): Promise<ProviderResponse> {
      if (request.stream) {
        throw new Error(
          'OpenAI-compatible provider streaming requires a streaming-capable adapter',
        );
      }

      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`;

      const response = await fetchImpl(options.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: request.model,
          messages: request.messages,
          temperature: request.temperature,
          top_p: request.topP,
          max_tokens: request.maxTokens,
          stream: request.stream,
        }),
      });

      const bodyText = await response.text();
      if (!response.ok) {
        throw new Error(`OpenAI-compatible provider request failed: ${response.status} ${bodyText}`);
      }

      const raw = JSON.parse(bodyText) as OpenAIChatCompletionResponse;
      const text = raw.choices?.[0]?.message?.content ?? raw.choices?.[0]?.text ?? '';

      return {
        id: raw.id ?? 'openai-compatible-response',
        model: raw.model ?? request.model,
        text,
        raw,
        usage: mapUsage(raw.usage),
      };
    },
  };
}
