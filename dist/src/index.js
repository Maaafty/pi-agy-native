import { locateAgyBinary } from "./process.js";
import { createAgyProviderController } from "./provider.js";
import { PROVIDER_ID } from "./types.js";
export default function piAgyNative(pi) {
    const controller = createAgyProviderController();
    pi.registerProvider(controller.provider);
    // Model discovery can take tens of seconds on a cold agy process. Keep Pi
    // startup instant with a conservative fallback catalog, then replace it with
    // agy's machine-readable catalog in the background. Re-registering the same
    // native Provider makes Pi rebuild its model snapshot immediately.
    if (locateAgyBinary()) {
        void controller.refreshModels()
            .then(() => pi.registerProvider(controller.provider))
            .catch(() => {
            // The request path still performs strict preflight and reports an
            // actionable error; startup model discovery is best-effort only.
        });
    }
    const warmup = (model, ctx) => {
        const active = model ?? ctx.model;
        if (!active || active.provider !== PROVIDER_ID) {
            void controller.reset();
            return;
        }
        void controller.warmup(active, ctx.sessionManager?.getSessionId?.(), ctx.thinkingLevel);
    };
    pi.on("session_start", (_event, ctx) => { warmup(ctx.model, ctx); });
    pi.on("model_select", (event, ctx) => { warmup(event.model, ctx); });
    pi.on("thinking_level_select", (_event, ctx) => { warmup(ctx.model, ctx); });
    pi.registerCommand("agy-native", {
        description: "Show, refresh, or reset the official agy-backed Antigravity provider",
        async handler(args, ctx) {
            const command = args.trim().toLowerCase();
            if (command === "refresh") {
                try {
                    const count = await controller.refreshModels();
                    pi.registerProvider(controller.provider);
                    ctx.ui.notify(`Antigravity model catalog refreshed: ${count} models`, "info");
                }
                catch (error) {
                    ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
                }
                return;
            }
            if (command === "reset") {
                await controller.reset();
                ctx.ui.notify("Antigravity conversations and persistent workers cleared", "info");
                return;
            }
            try {
                const status = await controller.status();
                if (!status.executable) {
                    ctx.ui.notify("agy not found. Install Antigravity CLI or set AGY_BIN.", "warning");
                    return;
                }
                ctx.ui.notify(`agy ${status.version} · ${status.models} models · ${status.workers} worker(s) · ${status.transport} · ${status.executable}`, "info");
            }
            catch (error) {
                ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
            }
        },
    });
    pi.on("session_shutdown", () => { void controller.reset(); });
}
//# sourceMappingURL=index.js.map