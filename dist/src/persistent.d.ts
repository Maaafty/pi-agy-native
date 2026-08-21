import { type ChildProcessWithoutNullStreams } from "node:child_process";
import type { AgyRunOptions, AgyRunResult } from "./types.js";
export type AgyInputSchema = "sdk-user" | "prompt-object";
export interface PersistentWorkerOptions extends Omit<AgyRunOptions, "prompt" | "signal" | "onConversationId" | "onTextDelta" | "onProgress" | "onUsage" | "hardTimeoutMs"> {
    inputSchema: AgyInputSchema;
    onClose?: (worker: AgyPersistentWorker) => void;
}
export declare class PersistentUnavailableError extends Error {
    readonly safeToRetry: boolean;
    constructor(message: string, safeToRetry: boolean);
}
export declare function buildPersistentAgyArgs(options: Pick<PersistentWorkerOptions, "model" | "effort" | "mode" | "sandbox" | "skipPermissions" | "printTimeout" | "conversationId" | "workspace">): string[];
export declare function encodeStreamInputPrompt(prompt: string, _schema?: AgyInputSchema): string;
export declare class AgyPersistentWorker {
    #private;
    readonly launch: PersistentWorkerOptions;
    readonly child: ChildProcessWithoutNullStreams;
    readonly signature: string;
    readonly inputSchema: AgyInputSchema;
    readonly initialConversationId?: string;
    constructor(launch: PersistentWorkerOptions);
    get pid(): number | undefined;
    get closed(): boolean;
    get busy(): boolean;
    get hasCompletedTurn(): boolean;
    runTurn(prompt: string, options: Pick<AgyRunOptions, "signal" | "onConversationId" | "onTextDelta" | "onProgress" | "onUsage" | "hardTimeoutMs">): Promise<AgyRunResult>;
    close(): Promise<void>;
}
export declare function persistentSignature(options: Pick<PersistentWorkerOptions, "executable" | "workspace" | "model" | "effort" | "mode" | "sandbox" | "skipPermissions" | "printTimeout" | "inputSchema">): string;
//# sourceMappingURL=persistent.d.ts.map