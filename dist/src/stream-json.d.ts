import type { AgyUsage } from "./types.js";
export interface AgyStreamEvent {
    event: string;
    conversation_id?: string;
    init?: {
        cwd?: string;
        permission_mode?: string;
        [key: string]: unknown;
    };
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
export declare class AgyNdjsonDecoder {
    #private;
    malformedLines: number;
    push(chunk: Buffer): AgyStreamEvent[];
    finish(): AgyStreamEvent[];
}
export declare function progressDelta(event: AgyStreamEvent): string | undefined;
export declare function eventConversationId(event: AgyStreamEvent): string | undefined;
export declare function normalizeUsage(raw: RawUsage | undefined): AgyUsage;
export {};
//# sourceMappingURL=stream-json.d.ts.map