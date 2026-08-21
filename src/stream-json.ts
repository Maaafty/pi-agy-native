import { StringDecoder } from "node:string_decoder";
import type { AgyUsage } from "./types.js";

const MAX_LINE_BYTES = 8 << 20;

export interface AgyStreamEvent {
  event: string;
  conversation_id?: string;
  init?: { cwd?: string; permission_mode?: string; [key: string]: unknown };
  step_update?: {
    conversation_id?: string;
    step_index?: number;
    state?: string;
    step_type?: string;
    text_delta?: string;
    usage?: RawUsage;
    tool_info?: unknown;
    subagent_info?: unknown;
    [key: string]: unknown;
  };
  result?: {
    conversation_id?: string;
    status?: string;
    response?: string;
    error?: string;
    usage?: RawUsage;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

interface RawUsage {
  input_tokens?: unknown;
  output_tokens?: unknown;
  thinking_tokens?: unknown;
  cache_read_tokens?: unknown;
  total_tokens?: unknown;
}

export class AgyNdjsonDecoder {
  #decoder = new StringDecoder("utf8");
  #buffer = "";
  #discardingOversize = false;
  malformedLines = 0;

  push(chunk: Buffer): AgyStreamEvent[] {
    return this.#consume(this.#decoder.write(chunk), false);
  }

  finish(): AgyStreamEvent[] {
    return this.#consume(this.#decoder.end(), true);
  }

  #consume(text: string, final: boolean): AgyStreamEvent[] {
    const events: AgyStreamEvent[] = [];
    this.#buffer += text;

    while (true) {
      const newline = this.#buffer.indexOf("\n");
      if (newline < 0) break;
      const line = this.#buffer.slice(0, newline).replace(/\r$/, "");
      this.#buffer = this.#buffer.slice(newline + 1);
      if (this.#discardingOversize) {
        this.#discardingOversize = false;
        continue;
      }
      this.#decodeLine(line, events);
    }

    if (!this.#discardingOversize && Buffer.byteLength(this.#buffer, "utf8") > MAX_LINE_BYTES) {
      this.malformedLines++;
      this.#buffer = "";
      this.#discardingOversize = true;
    }

    if (final && this.#buffer.length > 0 && !this.#discardingOversize) {
      this.#decodeLine(this.#buffer.replace(/\r$/, ""), events);
      this.#buffer = "";
    }

    return events;
  }

  #decodeLine(line: string, events: AgyStreamEvent[]): void {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (Buffer.byteLength(trimmed, "utf8") > MAX_LINE_BYTES) {
      this.malformedLines++;
      return;
    }
    try {
      const value = JSON.parse(trimmed) as unknown;
      if (typeof value === "object" && value !== null && typeof (value as { event?: unknown }).event === "string") {
        events.push(value as AgyStreamEvent);
      } else {
        this.malformedLines++;
      }
    } catch {
      this.malformedLines++;
    }
  }
}

export function progressDelta(event: AgyStreamEvent): string | undefined {
  if (event.event === "init") return "starting…\n";
  if (event.event !== "step_update" || !event.step_update) return;
  const step = event.step_update;
  if (step.step_type === "agent_response") return;
  if (typeof step.text_delta === "string" && step.text_delta) return step.text_delta;
  const thinking = step.thinking;
  if (typeof thinking === "string" && thinking) return thinking.endsWith("\n") ? thinking : `${thinking}\n`;
  if (!step.step_type) return;
  const state = typeof step.state === "string" && step.state ? ` ${step.state}` : "";
  const tool = toolLabel(step.tool_info);
  return `${step.step_type}${tool ? ` ${tool}` : ""}${state}\n`;
}

function toolLabel(info: unknown): string {
  if (!info || typeof info !== "object") return "";
  const record = info as Record<string, unknown>;
  const name = record.name ?? record.tool_name ?? record.toolName;
  return typeof name === "string" ? name : "";
}

export function eventConversationId(event: AgyStreamEvent): string | undefined {
  if ("conversation_id" in event && typeof event.conversation_id === "string") return event.conversation_id;
  if (event.event === "step_update" && typeof event.step_update?.conversation_id === "string") {
    return event.step_update.conversation_id;
  }
  if (event.event === "result" && typeof event.result?.conversation_id === "string") {
    return event.result.conversation_id;
  }
  return undefined;
}

function finiteInt(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0;
}

export function normalizeUsage(raw: RawUsage | undefined): AgyUsage {
  if (!raw) return { inputTokens: 0, outputTokens: 0, thinkingTokens: 0, cacheReadTokens: 0, totalTokens: 0 };
  const inputTokens = finiteInt(raw.input_tokens);
  const outputTokens = finiteInt(raw.output_tokens);
  const thinkingTokens = finiteInt(raw.thinking_tokens);
  const cacheReadTokens = finiteInt(raw.cache_read_tokens);
  const totalTokens = finiteInt(raw.total_tokens) || inputTokens + outputTokens;
  return { inputTokens, outputTokens, thinkingTokens, cacheReadTokens, totalTokens };
}
