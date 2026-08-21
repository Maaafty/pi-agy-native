import type { ThinkingLevel } from "@earendil-works/pi-ai";
export declare const PROVIDER_ID = "antigravity";
export declare const API_ID = "antigravity-cli";
export declare const BASE_URL = "local://agy";
export declare const MIN_AGY_VERSION: readonly [1, 1, 15];
export type Effort = "low" | "medium" | "high";
export type AgyMode = "default" | "accept-edits" | "plan";
export type AgyTransportMode = "auto" | "persistent" | "oneshot";
export interface AgyUsage {
    inputTokens: number;
    outputTokens: number;
    thinkingTokens: number;
    cacheReadTokens: number;
    totalTokens: number;
}
export interface AgyModelDescriptor {
    id: string;
    displayName: string;
    supportedEfforts: Effort[];
    contextWindow: number;
    maxTokens: number;
    reasoning: boolean;
}
export interface AgyRunOptions {
    executable: string;
    workspace: string;
    model: AgyModelDescriptor;
    effort?: Effort;
    mode: AgyMode;
    sandbox: boolean;
    skipPermissions: boolean;
    printTimeout: string;
    hardTimeoutMs: number;
    conversationId?: string;
    prompt: string;
    signal?: AbortSignal;
    onConversationId?: (id: string) => void;
    onTextDelta?: (delta: string) => void;
    onProgress?: (delta: string) => void;
    onUsage?: (usage: AgyUsage) => void;
}
export interface AgyRunResult {
    conversationId?: string;
    response: string;
    usage: AgyUsage;
    malformedLines: number;
}
export declare function desiredEffort(level: ThinkingLevel | undefined, supported: readonly Effort[]): Effort | undefined;
//# sourceMappingURL=types.d.ts.map