import { type Model, type Provider, type ThinkingLevel } from "@earendil-works/pi-ai";
import { AgyTransportManager } from "./transport.js";
import { SessionStore } from "./session.js";
import { type AgyModelDescriptor } from "./types.js";
export interface AgyProviderController {
    provider: Provider<string>;
    sessions: SessionStore;
    refreshModels(): Promise<number>;
    transports: AgyTransportManager;
    warmup(model: Model<string>, sessionId?: string, reasoning?: ThinkingLevel): Promise<void>;
    reset(): Promise<void>;
    status(): Promise<{
        executable?: string;
        version?: string;
        models: number;
        workers: number;
        transport: string;
    }>;
}
export declare function createAgyProviderController(initialCatalog?: AgyModelDescriptor[]): AgyProviderController;
//# sourceMappingURL=provider.d.ts.map