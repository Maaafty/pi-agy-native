import { createAssistantMessageEventStream, } from "@earendil-works/pi-ai";
import { buildPrompt } from "./context.js";
import { runtimeConfig } from "./config.js";
import { discoverModels, fallbackCatalog, toPiModels } from "./catalog.js";
import { checkAgyVersion } from "./preflight.js";
import { locateAgyBinary } from "./process.js";
import { AgyTransportManager } from "./transport.js";
import { sessionKey, SessionStore, stateAfterSuccess } from "./session.js";
import { API_ID, BASE_URL, PROVIDER_ID, desiredEffort } from "./types.js";
const ZERO_USAGE = {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    reasoning: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};
export function createAgyProviderController(initialCatalog = fallbackCatalog()) {
    let catalog = initialCatalog;
    let refreshInFlight;
    const sessions = new SessionStore();
    const transports = new AgyTransportManager();
    const streamSimple = (model, context, options) => {
        const stream = createAssistantMessageEventStream();
        const partial = baseMessage(model, "pending");
        stream.push({ type: "start", partial: cloneMessage(partial) });
        queueMicrotask(async () => {
            const executable = locateAgyBinary();
            if (!executable) {
                finishError(stream, partial, "agy was not found. Install Google Antigravity CLI or set AGY_BIN to its executable path.", false);
                return;
            }
            const config = runtimeConfig();
            const key = sessionKey(options?.sessionId, config.workspace);
            try {
                await sessions.runExclusive(key, async () => {
                    await checkAgyVersion(executable);
                    const descriptor = catalog.find((entry) => entry.id === model.id) ?? descriptorFromPiModel(model);
                    const existing = sessions.get(key);
                    const promptPlan = buildPrompt(context, existing);
                    let liveConversationId = promptPlan.conversationId;
                    let textIndex = -1;
                    let thinkingIndex = -1;
                    let usage = ZERO_USAGE;
                    const ensureTextBlock = () => {
                        if (textIndex >= 0)
                            return;
                        textIndex = partial.content.length;
                        partial.content.push({ type: "text", text: "" });
                        stream.push({ type: "text_start", contentIndex: textIndex, partial: cloneMessage(partial) });
                    };
                    const ensureThinkingBlock = () => {
                        if (thinkingIndex >= 0)
                            return;
                        thinkingIndex = partial.content.length;
                        partial.content.push({ type: "thinking", thinking: "" });
                        stream.push({ type: "thinking_start", contentIndex: thinkingIndex, partial: cloneMessage(partial) });
                    };
                    const result = await transports.run({
                        sessionKey: key,
                        transport: config.transport,
                        idleTimeoutMs: config.idleTimeoutMs,
                        allowWorkerReuse: promptPlan.continuing,
                        executable,
                        workspace: config.workspace,
                        model: descriptor,
                        effort: desiredEffort(options?.reasoning, descriptor.supportedEfforts),
                        mode: config.mode,
                        sandbox: config.sandbox,
                        skipPermissions: config.skipPermissions,
                        printTimeout: config.printTimeout,
                        hardTimeoutMs: options?.timeoutMs ? Math.min(config.hardTimeoutMs, options.timeoutMs) : config.hardTimeoutMs,
                        conversationId: promptPlan.conversationId,
                        prompt: promptPlan.prompt,
                        signal: options?.signal,
                        onConversationId(id) {
                            liveConversationId = id;
                            partial.responseId = id;
                        },
                        onTextDelta(delta) {
                            ensureTextBlock();
                            const block = partial.content[textIndex];
                            if (block?.type !== "text")
                                return;
                            block.text += delta;
                            stream.push({ type: "text_delta", contentIndex: textIndex, delta, partial: cloneMessage(partial) });
                        },
                        onProgress(delta) {
                            ensureThinkingBlock();
                            const block = partial.content[thinkingIndex];
                            if (block?.type !== "thinking")
                                return;
                            block.thinking += delta;
                            stream.push({ type: "thinking_delta", contentIndex: thinkingIndex, delta, partial: cloneMessage(partial) });
                        },
                        onUsage(next) {
                            usage = toPiUsage(next);
                            partial.usage = usage;
                        },
                    });
                    partial.usage = toPiUsage(result.usage);
                    partial.responseId = result.conversationId ?? liveConversationId;
                    if (thinkingIndex >= 0) {
                        const block = partial.content[thinkingIndex];
                        const thinking = block?.type === "thinking" ? block.thinking : "";
                        stream.push({ type: "thinking_end", contentIndex: thinkingIndex, content: thinking, partial: cloneMessage(partial) });
                    }
                    if (textIndex >= 0) {
                        const block = partial.content[textIndex];
                        const text = block?.type === "text" ? block.text : result.response;
                        stream.push({ type: "text_end", contentIndex: textIndex, content: text, partial: cloneMessage(partial) });
                    }
                    const finalMessage = {
                        ...partial,
                        content: partial.content.map((block) => ({ ...block })),
                        usage: partial.usage,
                        stopReason: "stop",
                        timestamp: Date.now(),
                    };
                    sessions.set(key, stateAfterSuccess(context, result.response, result.conversationId ?? liveConversationId));
                    stream.push({ type: "done", reason: "stop", message: finalMessage });
                    stream.end(finalMessage);
                });
            }
            catch (error) {
                sessions.delete(key);
                await transports.invalidate(key).catch(() => { });
                const aborted = options?.signal?.aborted || (error instanceof DOMException && error.name === "AbortError");
                finishError(stream, partial, error instanceof Error ? error.message : String(error), aborted);
            }
        });
        return stream;
    };
    const provider = {
        id: PROVIDER_ID,
        name: "Google Antigravity CLI",
        baseUrl: BASE_URL,
        auth: {
            apiKey: {
                name: "Local Antigravity CLI",
                async check() {
                    return locateAgyBinary() ? { type: "api_key", source: "official agy CLI" } : undefined;
                },
                async resolve() {
                    return locateAgyBinary()
                        ? { auth: { apiKey: "local-agy-cli" }, source: "official agy CLI keyring" }
                        : undefined;
                },
            },
        },
        getModels: () => toPiModels(catalog),
        stream: streamSimple,
        streamSimple,
    };
    return {
        provider,
        sessions,
        transports,
        async warmup(model, sessionId, reasoning) {
            const executable = locateAgyBinary();
            if (!executable)
                return;
            const config = runtimeConfig();
            if (config.transport === "oneshot")
                return;
            const descriptor = catalog.find((entry) => entry.id === model.id) ?? descriptorFromPiModel(model);
            await transports.warmup({
                sessionKey: sessionKey(sessionId, config.workspace),
                transport: config.transport,
                idleTimeoutMs: config.idleTimeoutMs,
                allowWorkerReuse: true,
                executable,
                workspace: config.workspace,
                model: descriptor,
                effort: desiredEffort(reasoning, descriptor.supportedEfforts),
                mode: config.mode,
                sandbox: config.sandbox,
                skipPermissions: config.skipPermissions,
                printTimeout: config.printTimeout,
                conversationId: sessions.get(sessionKey(sessionId, config.workspace))?.conversationId,
            });
        },
        async reset() {
            sessions.clear();
            await transports.clear();
        },
        refreshModels() {
            if (refreshInFlight)
                return refreshInFlight;
            refreshInFlight = (async () => {
                const executable = locateAgyBinary();
                if (!executable)
                    throw new Error("agy was not found");
                await checkAgyVersion(executable);
                catalog = await discoverModels(executable, 30_000);
                return catalog.length;
            })().finally(() => {
                refreshInFlight = undefined;
            });
            return refreshInFlight;
        },
        async status() {
            const executable = locateAgyBinary();
            const config = runtimeConfig();
            if (!executable)
                return { models: catalog.length, workers: transports.activeWorkers, transport: config.transport };
            const version = await checkAgyVersion(executable);
            return { executable, version, models: catalog.length, workers: transports.activeWorkers, transport: config.transport };
        },
    };
}
function descriptorFromPiModel(model) {
    return {
        id: model.id,
        displayName: model.name,
        supportedEfforts: [],
        contextWindow: model.contextWindow,
        maxTokens: model.maxTokens,
        reasoning: model.reasoning,
    };
}
function baseMessage(model, stopReason) {
    return {
        role: "assistant",
        content: [],
        api: API_ID,
        provider: PROVIDER_ID,
        model: model.id,
        usage: { ...ZERO_USAGE, cost: { ...ZERO_USAGE.cost } },
        stopReason,
        timestamp: Date.now(),
    };
}
function cloneMessage(message) {
    return {
        ...message,
        content: message.content.map((block) => ({ ...block })),
        usage: { ...message.usage, cost: { ...message.usage.cost } },
    };
}
function toPiUsage(usage) {
    return {
        input: usage.inputTokens,
        output: usage.outputTokens,
        cacheRead: usage.cacheReadTokens,
        cacheWrite: 0,
        reasoning: usage.thinkingTokens,
        totalTokens: usage.totalTokens,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    };
}
function finishError(stream, partial, message, aborted) {
    if (partial.content.length > 0) {
        const index = partial.content.findIndex((block) => block.type === "text");
        const block = index >= 0 ? partial.content[index] : undefined;
        if (block?.type === "text") {
            stream.push({ type: "text_end", contentIndex: index, content: block.text, partial: cloneMessage(partial) });
        }
    }
    const error = {
        ...cloneMessage(partial),
        stopReason: aborted ? "aborted" : "error",
        errorMessage: message,
        timestamp: Date.now(),
    };
    stream.push({ type: "error", reason: aborted ? "aborted" : "error", error });
    stream.end(error);
}
//# sourceMappingURL=provider.js.map