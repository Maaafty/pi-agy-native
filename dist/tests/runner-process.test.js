import assert from "node:assert/strict";
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runAgy } from "../src/runner.js";
const model = {
    id: "gemini-3.1-pro",
    displayName: "Gemini 3.1 Pro",
    supportedEfforts: ["low", "high"],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    reasoning: true,
};
async function fakeAgy(source) {
    const cwd = await mkdtemp(path.join(os.tmpdir(), "pi-agy-native-test-"));
    const executable = path.join(cwd, "agy-fake.mjs");
    await writeFile(executable, `#!/usr/bin/env node\n${source}\n`, "utf8");
    await chmod(executable, 0o755);
    return { executable, cwd };
}
test("runAgy consumes a real subprocess stream-json session", { skip: process.platform === "win32" }, async () => {
    const prompt = "test\n\"$HOME\" $(agy --help) 'quoted'";
    const { executable, cwd } = await fakeAgy(`
    const args = process.argv.slice(2);
    if (!args.includes("--output-format") || !args.includes("stream-json")) process.exit(7);
    const promptIndex = args.indexOf("-p");
    if (promptIndex < 0 || args[promptIndex + 1] !== ${JSON.stringify(prompt)}) process.exit(8);
    let pipedPrompt = "";
    for await (const chunk of process.stdin) pipedPrompt += chunk;
    if (pipedPrompt !== "") process.exit(9);
    console.log(JSON.stringify({ event: "init", conversation_id: "conv-test", init: { cwd: process.cwd() } }));
    console.log(JSON.stringify({ event: "step_update", step_update: { conversation_id: "conv-test", step_type: "agent_response", text_delta: "你好", usage: { input_tokens: 10, output_tokens: 2, thinking_tokens: 1, cache_read_tokens: 4, total_tokens: 12 } } }));
    console.log(JSON.stringify({ event: "step_update", step_update: { conversation_id: "conv-test", step_type: "agent_response", text_delta: "，Pi" } }));
    console.log(JSON.stringify({ event: "result", result: { conversation_id: "conv-test", status: "SUCCESS", response: "你好，Pi", usage: { input_tokens: 10, output_tokens: 3, thinking_tokens: 1, cache_read_tokens: 4, total_tokens: 13 } } }));
  `);
    const deltas = [];
    const ids = [];
    const result = await runAgy({
        executable,
        workspace: cwd,
        model,
        effort: "high",
        mode: "plan",
        sandbox: true,
        skipPermissions: false,
        printTimeout: "2m",
        hardTimeoutMs: 10_000,
        prompt,
        onTextDelta: (delta) => deltas.push(delta),
        onConversationId: (id) => ids.push(id),
    });
    assert.equal(result.response, "你好，Pi");
    assert.equal(result.conversationId, "conv-test");
    assert.deepEqual(deltas, ["你好", "，Pi"]);
    assert.deepEqual(ids, ["conv-test"]);
    assert.equal(result.usage.inputTokens, 10);
    assert.equal(result.usage.outputTokens, 3);
    assert.equal(result.usage.thinkingTokens, 1);
    assert.equal(result.usage.cacheReadTokens, 4);
});
test("runAgy surfaces an in-band agy result error", { skip: process.platform === "win32" }, async () => {
    const { executable, cwd } = await fakeAgy(`
    console.log(JSON.stringify({ event: "result", result: { status: "ERROR", error: "model unavailable" } }));
  `);
    await assert.rejects(runAgy({
        executable,
        workspace: cwd,
        model,
        mode: "plan",
        sandbox: true,
        skipPermissions: false,
        printTimeout: "2m",
        hardTimeoutMs: 10_000,
        prompt: "test",
    }), /model unavailable/);
});
test("runAgy keeps a reply when agy status=ERROR after a recovered tool failure", { skip: process.platform === "win32" }, async () => {
    const { executable, cwd } = await fakeAgy(`
    console.log(JSON.stringify({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "wrote it" } }));
    console.log(JSON.stringify({ event: "result", result: { status: "ERROR", error: "invalid artifact path", response: "wrote it" } }));
  `);
    const result = await runAgy({
        executable,
        workspace: cwd,
        model,
        mode: "plan",
        sandbox: true,
        skipPermissions: false,
        printTimeout: "2m",
        hardTimeoutMs: 10_000,
        prompt: "test",
    });
    assert.equal(result.response, "wrote it");
});
//# sourceMappingURL=runner-process.test.js.map