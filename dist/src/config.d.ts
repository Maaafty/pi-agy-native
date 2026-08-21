import type { AgyMode, AgyTransportMode } from "./types.js";
export interface RuntimeConfig {
    workspace: string;
    mode: AgyMode;
    sandbox: boolean;
    skipPermissions: boolean;
    printTimeout: string;
    hardTimeoutMs: number;
    idleTimeoutMs: number;
    transport: AgyTransportMode;
}
export declare function runtimeConfig(): RuntimeConfig;
//# sourceMappingURL=config.d.ts.map