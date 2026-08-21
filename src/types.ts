import type { ThinkingLevel } from "@earendil-works/pi-ai";

export const PROVIDER_ID = "antigravity";
export const API_ID = "antigravity-cli";
export const BASE_URL = "local://agy";
export const MIN_AGY_VERSION = [1, 1, 15] as const;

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

export function desiredEffort(level: ThinkingLevel | undefined, supported: readonly Effort[]): Effort | undefined {
  if (supported.length === 0) return undefined;
  const has = (value: Effort) => supported.includes(value);

  if (!level) {
    if (has("high")) return "high";
    if (has("medium")) return "medium";
    return supported[0];
  }

  if (level === "minimal" || level === "low") {
    if (has("low")) return "low";
    if (has("medium")) return "medium";
    return "high";
  }

  if (level === "medium") {
    if (has("medium")) return "medium";
    if (has("high")) return "high";
    return "low";
  }

  if (has("high")) return "high";
  if (has("medium")) return "medium";
  return "low";
}
