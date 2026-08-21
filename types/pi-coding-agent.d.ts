declare module "@earendil-works/pi-coding-agent" {
  import type { Model, Provider } from "@earendil-works/pi-ai";
  export interface ExtensionCommandContext {
    ui: { notify(message: string, level?: "info" | "warning" | "error"): void };
  }
  export interface ExtensionEventContext {
    model?: Model;
    thinkingLevel?: string;
    sessionManager?: { getSessionId?: () => string };
    ui: { notify(message: string, level?: "info" | "warning" | "error"): void };
  }
  export interface ExtensionAPI {
    registerProvider(provider: Provider): void;
    registerCommand(name: string, config: {
      description: string;
      handler(args: string, ctx: ExtensionCommandContext): void | Promise<void>;
    }): void;
    on(event: "session_shutdown", handler: () => void): void;
    on(event: "session_start" | "model_select" | "thinking_level_select", handler: (event: any, ctx: ExtensionEventContext) => void): void;
  }
}
