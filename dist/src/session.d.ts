import type { Context, Message } from "@earendil-works/pi-ai";
export interface SessionState {
    conversationId?: string;
    expectedPrefixCount: number;
    expectedPrefixFingerprint?: string;
}
export declare class SessionStore {
    #private;
    get(key: string): SessionState | undefined;
    set(key: string, state: SessionState): void;
    delete(key: string): void;
    clear(): void;
    runExclusive<T>(key: string, operation: () => Promise<T>): Promise<T>;
}
export declare function sessionKey(sessionId: string | undefined, workspace: string): string;
export declare function canContinue(state: SessionState | undefined, context: Context): boolean;
export declare function stateAfterSuccess(context: Context, responseText: string, conversationId?: string): SessionState;
export declare function fingerprintMessages(messages: readonly Message[]): string;
//# sourceMappingURL=session.d.ts.map