import { spawn } from "node:child_process";
import { AgyNdjsonDecoder, eventConversationId, normalizeUsage, progressDelta } from "./stream-json.js";
import { terminateProcessTree } from "./process.js";
const STDERR_LIMIT = 8 * 1024;
export function buildAgyArgs(options) {
    const args = [
        "-p",
        options.prompt,
        "--output-format",
        "stream-json",
        "--model",
        options.model.id,
        "--mode",
        options.mode,
        "--print-timeout",
        options.printTimeout,
        "--add-dir",
        options.workspace,
    ];
    if (options.effort)
        args.push("--effort", options.effort);
    if (options.conversationId)
        args.push("--conversation", options.conversationId);
    if (options.sandbox)
        args.push("--sandbox");
    if (options.skipPermissions)
        args.push("--dangerously-skip-permissions");
    return args;
}
export async function runAgy(options) {
    if (options.signal?.aborted)
        throw new DOMException("Antigravity request aborted", "AbortError");
    const args = buildAgyArgs(options);
    const child = spawn(options.executable, args, {
        cwd: options.workspace,
        env: process.env,
        shell: false,
        windowsHide: true,
        detached: process.platform !== "win32",
        stdio: ["pipe", "pipe", "pipe"],
    });
    const decoder = new AgyNdjsonDecoder();
    let stderr = "";
    let response = "";
    let finalResponse = "";
    let finalStatus = "";
    let finalError = "";
    let conversationId = options.conversationId;
    let usage = normalizeUsage(undefined);
    let sawResult = false;
    let lastProgress = "";
    let settled = false;
    let spawnError;
    const appendStderr = (chunk) => {
        if (stderr.length >= STDERR_LIMIT)
            return;
        stderr += chunk.toString("utf8").slice(0, STDERR_LIMIT - stderr.length);
    };
    child.stderr.on("data", appendStderr);
    child.once("error", (error) => { spawnError = error; });
    // agy 1.1.1+ treats -p/--print as a prompt-valued flag. Keep stdin empty:
    // piping the prompt while also passing bare -p can be interpreted incorrectly
    // by agy and has been observed to trigger an internal `agy --help` tool call.
    child.stdin.end();
    const onEvent = (event) => {
        const progress = progressDelta(event);
        if (progress && progress !== lastProgress) {
            lastProgress = progress;
            options.onProgress?.(progress);
        }
        const eventConversation = eventConversationId(event);
        if (eventConversation && eventConversation !== conversationId) {
            conversationId = eventConversation;
            options.onConversationId?.(eventConversation);
        }
        if (event.event === "step_update" && event.step_update) {
            const step = event.step_update;
            if (step.step_type === "agent_response" && typeof step.text_delta === "string" && step.text_delta) {
                response += step.text_delta;
                options.onTextDelta?.(step.text_delta);
            }
            if (step.usage) {
                usage = normalizeUsage(step.usage);
                options.onUsage?.(usage);
            }
            return;
        }
        if (event.event === "result" && event.result) {
            sawResult = true;
            finalStatus = typeof event.result.status === "string" ? event.result.status : "";
            finalError = typeof event.result.error === "string" ? event.result.error : "";
            finalResponse = typeof event.result.response === "string" ? event.result.response : "";
            if (event.result.usage) {
                usage = normalizeUsage(event.result.usage);
                options.onUsage?.(usage);
            }
        }
    };
    const abortController = new AbortController();
    const abort = async () => {
        if (settled || abortController.signal.aborted)
            return;
        abortController.abort();
        await terminateProcessTree(child);
    };
    const callerAbort = () => { void abort(); };
    options.signal?.addEventListener("abort", callerAbort, { once: true });
    const hardTimer = setTimeout(() => { void abort(); }, options.hardTimeoutMs);
    hardTimer.unref();
    try {
        for await (const chunk of child.stdout) {
            for (const event of decoder.push(chunk))
                onEvent(event);
            if (sawResult)
                break;
            if (abortController.signal.aborted)
                break;
        }
        for (const event of decoder.finish())
            onEvent(event);
        if (sawResult && child.exitCode === null) {
            const exited = await waitForExit(child, 1_500);
            if (!exited)
                await terminateProcessTree(child, 250);
        }
        else if (child.exitCode === null && !abortController.signal.aborted) {
            await waitForExit(child, 1_500);
        }
        settled = true;
        if (spawnError)
            throw new Error(`Failed to spawn agy: ${spawnError.message}`);
        if (options.signal?.aborted)
            throw new DOMException("Antigravity request aborted", "AbortError");
        if (abortController.signal.aborted && !sawResult) {
            throw new Error(`Antigravity request exceeded hard timeout (${Math.round(options.hardTimeoutMs / 1000)}s)`);
        }
        if (!sawResult) {
            throw new Error(stderr.trim() || `agy exited without a terminal result (code ${child.exitCode ?? "unknown"})`);
        }
        if (finalStatus && finalStatus !== "SUCCESS") {
            throw new Error(finalError || stderr.trim() || `agy reported ${finalStatus}`);
        }
        if (!response && finalResponse) {
            response = finalResponse;
            options.onTextDelta?.(finalResponse);
        }
        if (!response)
            throw new Error(stderr.trim() || "agy returned an empty response");
        return {
            conversationId,
            response,
            usage,
            malformedLines: decoder.malformedLines,
        };
    }
    finally {
        settled = true;
        clearTimeout(hardTimer);
        options.signal?.removeEventListener("abort", callerAbort);
        if (child.exitCode === null)
            await terminateProcessTree(child, 100);
    }
}
function waitForExit(child, timeoutMs) {
    if (child.exitCode !== null)
        return Promise.resolve(true);
    return new Promise((resolve) => {
        let done = false;
        const finish = (value) => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            resolve(value);
        };
        const timer = setTimeout(() => finish(false), timeoutMs);
        timer.unref();
        child.once("close", () => finish(true));
        child.once("error", () => finish(true));
    });
}
//# sourceMappingURL=runner.js.map