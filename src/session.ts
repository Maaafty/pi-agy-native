import { createHash } from "node:crypto";
import type { AssistantMessage, Context, Message } from "@earendil-works/pi-ai";

export interface SessionState {
  conversationId?: string;
  expectedPrefixCount: number;
  expectedPrefixFingerprint?: string;
}

export class SessionStore {
  #states = new Map<string, SessionState>();
  #tails = new Map<string, Promise<void>>();

  get(key: string): SessionState | undefined {
    const value = this.#states.get(key);
    return value ? { ...value } : undefined;
  }

  set(key: string, state: SessionState): void {
    this.#states.set(key, { ...state });
  }

  delete(key: string): void {
    this.#states.delete(key);
  }

  clear(): void {
    this.#states.clear();
    this.#tails.clear();
  }

  async runExclusive<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.#tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    const tail = previous.then(() => current);
    this.#tails.set(key, tail);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (this.#tails.get(key) === tail) this.#tails.delete(key);
    }
  }
}

export function sessionKey(sessionId: string | undefined, workspace: string): string {
  return sessionId?.trim() ? `${workspace}\u0000${sessionId}` : `${workspace}\u0000anonymous`;
}

export function canContinue(state: SessionState | undefined, context: Context): boolean {
  if (!state?.conversationId || !state.expectedPrefixFingerprint) return false;
  if (context.messages.length < state.expectedPrefixCount) return false;
  return fingerprintMessages(context.messages.slice(0, state.expectedPrefixCount)) === state.expectedPrefixFingerprint;
}

export function stateAfterSuccess(context: Context, responseText: string, conversationId?: string): SessionState {
  const synthetic: AssistantMessage = {
    role: "assistant",
    content: [{ type: "text", text: responseText }],
    api: "antigravity-cli",
    provider: "antigravity",
    model: "",
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: 0,
  };
  const messages = [...context.messages, synthetic];
  return {
    conversationId,
    expectedPrefixCount: messages.length,
    expectedPrefixFingerprint: fingerprintMessages(messages),
  };
}

export function fingerprintMessages(messages: readonly Message[]): string {
  const hash = createHash("sha256");
  for (const message of messages) {
    hash.update(message.role);
    hash.update("\0");
    if (message.role === "user") {
      hash.update(serializeInputContent(message.content));
    } else if (message.role === "assistant") {
      for (const block of message.content) {
        if (block.type === "thinking") continue; // ponytail: thinking is display-only, hashing it breaks worker reuse
        if (block.type === "text") hash.update(`text:${block.text}`);
        else hash.update(`tool:${block.name}:${JSON.stringify(block.arguments)}`);
        hash.update("\0");
      }
    } else {
      hash.update(message.toolName);
      hash.update("\0");
      hash.update(serializeInputContent(message.content));
    }
    hash.update("\n");
  }
  return hash.digest("hex");
}

function serializeInputContent(content: string | readonly { type: string; text?: string; mimeType?: string }[]): string {
  if (typeof content === "string") return content;
  return content.map((part) => part.type === "text" ? part.text ?? "" : `[image:${part.mimeType ?? "unknown"}]`).join("\n");
}
