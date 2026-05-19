/**
 * Type declarations for modules only available inside the Pi runtime.
 * These allow the project to typecheck without the Pi runtime installed.
 */

declare module '@earendil-works/pi-ai' {
  export type TextContent = { type: 'text'; text: string };
  export type ImageContent = { type: 'image'; data: string; mimeType: string };

  export type MessageContent = TextContent | ImageContent;

  export type Message = {
    role: 'system' | 'user' | 'assistant';
    content: MessageContent[];
    timestamp: number;
  };

  export type CompleteOptions = {
    apiKey?: string;
    headers?: Record<string, string>;
    signal?: AbortSignal;
  };

  export type StopReason = 'end_turn' | 'stop_sequence' | 'max_tokens' | 'aborted' | 'tool_use' | 'refusal';

  export type CompleteResult = {
    stopReason: StopReason;
    content: MessageContent[];
    usage?: { input_tokens?: number; output_tokens?: number };
  };

  export function complete(
    model: unknown,
    input: { messages: Message[] },
    options?: CompleteOptions,
  ): Promise<CompleteResult>;

  export function StringEnum<T extends readonly string[]>(
    values: T,
  ): T extends readonly [infer V, ...infer _Rest]
    ? V
    : T extends readonly (infer V)[]
      ? V
      : never;

  export { Type };
}

declare module 'typebox' {
  import type { TSchema, Static } from '@sinclair/typebox';
  export { Type, TSchema, Static };
  const Type: {
    String(options?: { default?: string }): TSchema;
    Number(options?: { default?: number }): TSchema;
    Boolean(options?: { default?: boolean }): TSchema;
    Object<T extends Record<string, TSchema>>(properties: T): TSchema;
    Array<T extends TSchema>(items: T): TSchema;
    Record(key: TSchema, value: TSchema): TSchema;
    Optional<T extends TSchema>(schema: T): TSchema;
    Literal<T extends string | number | boolean>(value: T): TSchema;
    Union<T extends TSchema[]>(schemas: T): TSchema;
  };
}

declare module '@earendil-works/pi-coding-agent' {
  import type { PiModelLike } from '../../.pi/extensions/preset2agent/providers';

  export type ExtensionContext = {
    cwd: string;
    model?: PiModelLike;
    modelRegistry: {
      find(provider: string, model: string): PiModelLike | undefined;
      getApiKeyAndHeaders(model: PiModelLike): Promise<
        | { ok: true; apiKey?: string; headers?: Record<string, string> }
        | { ok: false; error: string }
      >;
    };
    sessionManager?: {
      getBranch?: () => unknown[];
    };
    signal: AbortSignal;
    ui: {
      notify(message: string, level: 'info' | 'warn' | 'error'): void;
    };
  };

  export type ToolResult = {
    content?: Array<{ type: 'text'; text: string }>;
    details?: Record<string, unknown>;
    terminate?: boolean;
  };

  export type ExtensionTool = {
    name: string;
    label?: string;
    description: string;
    promptSnippet?: string;
    promptGuidelines?: string[];
    parameters: unknown;
    execute(
      toolCallId: string,
      params: unknown,
      signal: AbortSignal,
      onUpdate: (update: unknown) => void,
      ctx: ExtensionContext,
    ): Promise<ToolResult>;
  };

  export type ExtensionAPI = {
    registerTool(tool: ExtensionTool): void;
    registerCommand(
      name: string,
      config: {
        description: string;
        handler: (args: string[], ctx: ExtensionContext) => Promise<void> | void;
      },
    ): void;
    appendEntry(type: string, data: unknown): void;
  };
}
