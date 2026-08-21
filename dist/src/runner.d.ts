import type { AgyRunOptions, AgyRunResult } from "./types.js";
export declare function buildAgyArgs(options: Pick<AgyRunOptions, "model" | "effort" | "mode" | "sandbox" | "skipPermissions" | "printTimeout" | "conversationId" | "workspace" | "prompt">): string[];
export declare function runAgy(options: AgyRunOptions): Promise<AgyRunResult>;
//# sourceMappingURL=runner.d.ts.map