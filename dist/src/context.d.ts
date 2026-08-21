import type { Context } from "@earendil-works/pi-ai";
import type { SessionState } from "./session.js";
export interface PromptPlan {
    prompt: string;
    conversationId?: string;
    continuing: boolean;
}
export declare function buildPrompt(context: Context, state: SessionState | undefined): PromptPlan;
//# sourceMappingURL=context.d.ts.map