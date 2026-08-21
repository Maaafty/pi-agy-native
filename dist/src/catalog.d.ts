import type { Model, ThinkingLevelMap } from "@earendil-works/pi-ai";
import { type AgyModelDescriptor, type Effort } from "./types.js";
export declare function fallbackCatalog(): AgyModelDescriptor[];
export declare function parseModelRows(output: string): AgyModelDescriptor[];
export declare function discoverModels(executable: string, timeoutMs?: number): Promise<AgyModelDescriptor[]>;
export declare function parseModelsEnvelope(output: string): AgyModelDescriptor[];
export declare function thinkingLevelMap(supported: readonly Effort[]): ThinkingLevelMap | undefined;
export declare function toPiModels(catalog: readonly AgyModelDescriptor[]): Model<string>[];
//# sourceMappingURL=catalog.d.ts.map