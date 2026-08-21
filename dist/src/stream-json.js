import { StringDecoder } from "node:string_decoder";
const MAX_LINE_BYTES = 8 << 20;
export class AgyNdjsonDecoder {
    #decoder = new StringDecoder("utf8");
    #buffer = "";
    #discardingOversize = false;
    malformedLines = 0;
    push(chunk) {
        return this.#consume(this.#decoder.write(chunk), false);
    }
    finish() {
        return this.#consume(this.#decoder.end(), true);
    }
    #consume(text, final) {
        const events = [];
        this.#buffer += text;
        while (true) {
            const newline = this.#buffer.indexOf("\n");
            if (newline < 0)
                break;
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
    #decodeLine(line, events) {
        const trimmed = line.trim();
        if (!trimmed)
            return;
        if (Buffer.byteLength(trimmed, "utf8") > MAX_LINE_BYTES) {
            this.malformedLines++;
            return;
        }
        try {
            const value = JSON.parse(trimmed);
            if (typeof value === "object" && value !== null && typeof value.event === "string") {
                events.push(value);
            }
            else {
                this.malformedLines++;
            }
        }
        catch {
            this.malformedLines++;
        }
    }
}
export function progressDelta(event) {
    if (event.event === "init")
        return "starting…\n";
    if (event.event !== "step_update" || !event.step_update)
        return;
    const step = event.step_update;
    if (step.step_type === "agent_response")
        return;
    if (typeof step.text_delta === "string" && step.text_delta)
        return step.text_delta;
    const thinking = step.thinking;
    if (typeof thinking === "string" && thinking)
        return thinking.endsWith("\n") ? thinking : `${thinking}\n`;
    if (!step.step_type)
        return;
    const state = typeof step.state === "string" && step.state ? ` ${step.state}` : "";
    const tool = toolLabel(step.tool_info);
    return `${step.step_type}${tool ? ` ${tool}` : ""}${state}\n`;
}
function toolLabel(info) {
    if (!info || typeof info !== "object")
        return "";
    const record = info;
    const name = record.name ?? record.tool_name ?? record.toolName;
    return typeof name === "string" ? name : "";
}
export function eventConversationId(event) {
    if ("conversation_id" in event && typeof event.conversation_id === "string")
        return event.conversation_id;
    if (event.event === "step_update" && typeof event.step_update?.conversation_id === "string") {
        return event.step_update.conversation_id;
    }
    if (event.event === "result" && typeof event.result?.conversation_id === "string") {
        return event.result.conversation_id;
    }
    return undefined;
}
function finiteInt(value) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0;
}
export function normalizeUsage(raw) {
    if (!raw)
        return { inputTokens: 0, outputTokens: 0, thinkingTokens: 0, cacheReadTokens: 0, totalTokens: 0 };
    const inputTokens = finiteInt(raw.input_tokens);
    const outputTokens = finiteInt(raw.output_tokens);
    const thinkingTokens = finiteInt(raw.thinking_tokens);
    const cacheReadTokens = finiteInt(raw.cache_read_tokens);
    const totalTokens = finiteInt(raw.total_tokens) || inputTokens + outputTokens;
    return { inputTokens, outputTokens, thinkingTokens, cacheReadTokens, totalTokens };
}
//# sourceMappingURL=stream-json.js.map