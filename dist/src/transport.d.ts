import { type AgyInputSchema } from "./persistent.js";
import type { AgyRunOptions, AgyRunResult, AgyTransportMode } from "./types.js";
export interface TransportRunOptions extends AgyRunOptions {
    sessionKey: string;
    transport: AgyTransportMode;
    idleTimeoutMs: number;
    allowWorkerReuse: boolean;
    inputSchema?: AgyInputSchema;
}
export type TransportWarmupOptions = Omit<TransportRunOptions, "prompt" | "signal" | "onConversationId" | "onTextDelta" | "onProgress" | "onUsage" | "hardTimeoutMs">;
export declare class AgyTransportManager {
    #private;
    get activeWorkers(): number;
    run(options: TransportRunOptions): Promise<AgyRunResult>;
    warmup(options: TransportWarmupOptions): Promise<void>;
    invalidate(key: string): Promise<void>;
    clear(): Promise<void>;
}
//# sourceMappingURL=transport.d.ts.map