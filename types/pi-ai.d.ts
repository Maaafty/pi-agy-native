declare module "@earendil-works/pi-ai" {
  export type Api = string;
  export type ProviderId = string;
  export type ThinkingLevel = "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
  export type ThinkingLevelMap = Partial<Record<"off" | ThinkingLevel, string | null>>;

  export interface TextContent { type: "text"; text: string }
  export interface ThinkingContent { type: "thinking"; thinking: string; thinkingSignature?: string }
  export interface ToolCall { type: "toolCall"; id: string; name: string; arguments: Record<string, any> }
  export interface ImageContent { type: "image"; data: string; mimeType: string }

  export interface Usage {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    reasoning?: number;
    totalTokens: number;
    cost: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
  }

  export interface UserMessage {
    role: "user";
    content: string | (TextContent | ImageContent)[];
    timestamp: number;
  }
  export interface AssistantMessage {
    role: "assistant";
    content: (TextContent | ThinkingContent | ToolCall)[];
    api: Api;
    provider: ProviderId;
    model: string;
    responseId?: string;
    usage: Usage;
    stopReason: "pending" | "stop" | "length" | "toolUse" | "error" | "aborted" | "deferred";
    errorMessage?: string;
    timestamp: number;
  }
  export interface ToolResultMessage {
    role: "toolResult";
    toolCallId: string;
    toolName: string;
    content: (TextContent | ImageContent)[];
    isError: boolean;
    timestamp: number;
  }
  export type Message = UserMessage | AssistantMessage | ToolResultMessage;
  export interface Tool { name: string; description: string; parameters: unknown }
  export interface Context { systemPrompt?: string; messages: Message[]; tools?: Tool[] }

  export interface Model<TApi extends Api = Api> {
    id: string;
    name: string;
    api: TApi;
    provider: ProviderId;
    baseUrl: string;
    reasoning: boolean;
    thinkingLevelMap?: ThinkingLevelMap;
    input: ("text" | "image")[];
    cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
    contextWindow: number;
    maxTokens: number;
  }

  export interface StreamOptions {
    signal?: AbortSignal;
    sessionId?: string;
    timeoutMs?: number;
    apiKey?: string;
    headers?: Record<string, string | null>;
    env?: Record<string, string>;
  }
  export interface SimpleStreamOptions extends StreamOptions {
    reasoning?: ThinkingLevel;
  }
  export type ApiStreamOptions<TApi extends Api> = StreamOptions & Record<string, unknown>;

  export type AssistantMessageEvent =
    | { type: "start"; partial: AssistantMessage }
    | { type: "text_start"; contentIndex: number; partial: AssistantMessage }
    | { type: "text_delta"; contentIndex: number; delta: string; partial: AssistantMessage }
    | { type: "text_end"; contentIndex: number; content: string; partial: AssistantMessage }
    | { type: "thinking_start"; contentIndex: number; partial: AssistantMessage }
    | { type: "thinking_delta"; contentIndex: number; delta: string; partial: AssistantMessage }
    | { type: "thinking_end"; contentIndex: number; content: string; partial: AssistantMessage }
    | { type: "done"; reason: "stop" | "length" | "toolUse" | "deferred"; message: AssistantMessage }
    | { type: "error"; reason: "aborted" | "error"; error: AssistantMessage };

  export interface AssistantMessageEventStream {
    push(event: AssistantMessageEvent): void;
    end(message?: AssistantMessage): void;
  }
  export function createAssistantMessageEventStream(): AssistantMessageEventStream;

  export interface Provider<TApi extends Api = Api> {
    readonly id: string;
    readonly name: string;
    readonly baseUrl?: string;
    readonly auth: {
      apiKey?: {
        name: string;
        check?(input: { ctx: unknown; credential?: { type: "api_key"; key?: string }; signal: AbortSignal }): Promise<{ source?: string; type: "api_key" } | undefined>;
        resolve(input: { ctx: unknown; credential?: { type: "api_key"; key?: string }; signal: AbortSignal }): Promise<{ auth: { apiKey?: string }; source?: string } | undefined>;
      }
    };
    getModels(): readonly Model<TApi>[];
    stream<T extends TApi>(model: Model<T>, context: Context, options?: ApiStreamOptions<T>): AssistantMessageEventStream;
    streamSimple(model: Model<TApi>, context: Context, options?: SimpleStreamOptions): AssistantMessageEventStream;
  }
}
