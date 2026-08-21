import assert from "node:assert/strict";
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildPersistentAgyArgs, encodeStreamInputPrompt } from "../src/persistent.js";
import { AgyTransportManager } from "../src/transport.js";
const model = {
    id: "gemini-3.7-flash",
    displayName: "Gemini 3.7 Flash",
    supportedEfforts: ["low", "medium", "high"],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    reasoning: true,
};
async function fakeAgy(source) {
    const cwd = await mkdtemp(path.join(os.tmpdir(), "pi-agy-persistent-test-"));
    const executable = path.join(cwd, "agy-fake.mjs");
    await writeFile(executable, `#!/usr/bin/env node\n${source}\n`, "utf8");
    await chmod(executable, 0o755);
    return { executable, cwd };
}
function base(executable, cwd) {
    return {
        executable,
        workspace: cwd,
        model,
        effort: "high",
        mode: "plan",
        sandbox: true,
        skipPermissions: false,
        printTimeout: "2m",
        hardTimeoutMs: 10_000,
        idleTimeoutMs: 60_000,
        transport: "persistent",
        sessionKey: `${cwd}\0session-1`,
    };
}
test("persistent args use bidirectional stream-json and keep prompt out of argv", () => {
    const args = buildPersistentAgyArgs({
        model,
        effort: "high",
        mode: "plan",
        sandbox: true,
        skipPermissions: false,
        printTimeout: "2m",
        workspace: "/repo",
    });
    assert.deepEqual(args.slice(0, 4), ["--input-format", "stream-json", "--output-format", "stream-json"]);
    assert.ok(args.includes("--sandbox"));
    assert.equal(args.includes("--dangerously-skip-permissions"), false);
    assert.equal(args.includes("-p"), false);
    assert.equal(args.includes("secret prompt"), false);
});
test("stream input encoder preserves unicode and shell-looking text as JSON data", () => {
    const prompt = "你好 👋 $HOME $(agy --help) 'quoted'\nsecond line";
    const line = encodeStreamInputPrompt(prompt);
    assert.ok(line.endsWith("\n"));
    const value = JSON.parse(line);
    assert.equal(value.event, "user");
    assert.equal(value.message.content, prompt);
});
test("persistent transport reuses one agy process for two Pi turns", { skip: process.platform === "win32" }, async () => {
    const { executable, cwd } = await fakeAgy(`
    const args = process.argv.slice(2);
    if (!args.includes("--input-format") || !args.includes("stream-json")) process.exit(11);
    let n = 0;
    let buffer = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      buffer += chunk;
      while (buffer.includes("\\n")) {
        const i = buffer.indexOf("\\n");
        const line = buffer.slice(0, i); buffer = buffer.slice(i + 1);
        if (!line.trim()) continue;
        const input = JSON.parse(line);
        const prompt = input?.message?.content ?? input?.prompt;
        n += 1;
        const conv = "conv-persistent";
        if (n === 1) console.log(JSON.stringify({ event: "init", conversation_id: conv, init: { pid: process.pid } }));
        console.log(JSON.stringify({ event: "step_update", step_update: { conversation_id: conv, step_type: "agent_response", text_delta: "turn" + n + ":" + prompt } }));
        console.log(JSON.stringify({ event: "result", result: { conversation_id: conv, status: "SUCCESS", response: "turn" + n + ":" + prompt, usage: { input_tokens: n * 10, output_tokens: 2, thinking_tokens: 1, cache_read_tokens: n === 2 ? 7 : 0, total_tokens: n * 10 + 2 } } }));
      }
    });
  `);
    const manager = new AgyTransportManager();
    const opts = base(executable, cwd);
    const first = await manager.run({ ...opts, prompt: "one", allowWorkerReuse: false });
    const workersAfterFirst = manager.activeWorkers;
    const second = await manager.run({ ...opts, prompt: "two", conversationId: first.conversationId, allowWorkerReuse: true });
    assert.equal(first.response, "turn1:one");
    assert.equal(second.response, "turn2:two");
    assert.equal(second.conversationId, "conv-persistent");
    assert.equal(second.usage.cacheReadTokens, 7);
    assert.equal(workersAfterFirst, 1);
    assert.equal(manager.activeWorkers, 1);
    await manager.clear();
    assert.equal(manager.activeWorkers, 0);
});
test("branch divergence recreates the persistent worker", { skip: process.platform === "win32" }, async () => {
    const markerDir = await mkdtemp(path.join(os.tmpdir(), "pi-agy-worker-marker-"));
    const marker = path.join(markerDir, "pids.txt");
    const { executable, cwd } = await fakeAgy(`
    import { appendFileSync } from "node:fs";
    appendFileSync(${JSON.stringify(marker)}, String(process.pid) + "\\n");
    let buffer = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", chunk => {
      buffer += chunk;
      while (buffer.includes("\\n")) {
        const i = buffer.indexOf("\\n"); const line = buffer.slice(0, i); buffer = buffer.slice(i + 1);
        if (!line.trim()) continue;
        const p = JSON.parse(line)?.message?.content ?? "";
        console.log(JSON.stringify({ event: "result", result: { conversation_id: "c-" + process.pid, status: "SUCCESS", response: p || "ok" } }));
      }
    });
  `);
    const manager = new AgyTransportManager();
    const opts = base(executable, cwd);
    await manager.run({ ...opts, prompt: "first", allowWorkerReuse: false });
    await manager.run({ ...opts, prompt: "reseeded context", allowWorkerReuse: false });
    await manager.clear();
    const { readFile } = await import("node:fs/promises");
    const pids = (await readFile(marker, "utf8")).trim().split(/\s+/);
    assert.equal(pids.length, 2);
    assert.notEqual(pids[0], pids[1]);
});
test("auto falls back to one-shot only when persistent fails before any event", { skip: process.platform === "win32" }, async () => {
    const { executable, cwd } = await fakeAgy(`
    const args = process.argv.slice(2);
    if (args.includes("--input-format")) {
      process.stdin.once("data", () => { console.error("unsupported structured input"); process.exit(2); });
    } else {
      const i = args.indexOf("-p");
      const prompt = args[i + 1];
      console.log(JSON.stringify({ event: "result", result: { conversation_id: "oneshot", status: "SUCCESS", response: "fallback:" + prompt } }));
    }
  `);
    const manager = new AgyTransportManager();
    const result = await manager.run({ ...base(executable, cwd), transport: "auto", prompt: "hello", allowWorkerReuse: false });
    assert.equal(result.response, "fallback:hello");
    assert.equal(manager.activeWorkers, 0);
});
test("auto never retries one-shot after persistent emitted an event", { skip: process.platform === "win32" }, async () => {
    const { executable, cwd } = await fakeAgy(`
    const args = process.argv.slice(2);
    if (args.includes("--input-format")) {
      process.stdin.once("data", () => {
        console.log(JSON.stringify({ event: "init", conversation_id: "started" }));
        console.log(JSON.stringify({ event: "step_update", step_update: { conversation_id: "started", step_type: "user_input", state: "DONE" } }));
        setTimeout(() => process.exit(3), 10);
      });
    } else {
      console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", response: "SHOULD-NOT-RETRY" } }));
    }
  `);
    const manager = new AgyTransportManager();
    await assert.rejects(manager.run({ ...base(executable, cwd), transport: "auto", prompt: "editing turn", allowWorkerReuse: false }), /exited unexpectedly|code 3/);
});
test("changing effort recreates a worker even when Pi history can continue", { skip: process.platform === "win32" }, async () => {
    const markerDir = await mkdtemp(path.join(os.tmpdir(), "pi-agy-effort-marker-"));
    const marker = path.join(markerDir, "pids.txt");
    const { executable, cwd } = await fakeAgy(`
    import { appendFileSync } from "node:fs";
    appendFileSync(${JSON.stringify(marker)}, String(process.pid) + "\\n");
    let b = ""; process.stdin.setEncoding("utf8");
    process.stdin.on("data", c => { b += c; while (b.includes("\\n")) { const i=b.indexOf("\\n"); const line=b.slice(0,i); b=b.slice(i+1); if(!line.trim()) continue; const p=JSON.parse(line)?.message?.content ?? "ok"; console.log(JSON.stringify({event:"result",result:{conversation_id:"c",status:"SUCCESS",response:p}})); } });
  `);
    const manager = new AgyTransportManager();
    const opts = base(executable, cwd);
    await manager.run({ ...opts, effort: "high", prompt: "one", allowWorkerReuse: false });
    await manager.run({ ...opts, effort: "low", prompt: "two", allowWorkerReuse: true, conversationId: "c" });
    await manager.clear();
    const { readFile } = await import("node:fs/promises");
    const pids = (await readFile(marker, "utf8")).trim().split(/\s+/);
    assert.equal(pids.length, 2);
    assert.notEqual(pids[0], pids[1]);
});
test("idle timeout cleans up a persistent worker", { skip: process.platform === "win32" }, async () => {
    const { executable, cwd } = await fakeAgy(`
    let b = ""; process.stdin.setEncoding("utf8");
    process.stdin.on("data", c => { b += c; while (b.includes("\\n")) { const i=b.indexOf("\\n"); const line=b.slice(0,i); b=b.slice(i+1); if(!line.trim()) continue; console.log(JSON.stringify({event:"result",result:{conversation_id:"idle",status:"SUCCESS",response:"ok"}})); } });
  `);
    const manager = new AgyTransportManager();
    await manager.run({ ...base(executable, cwd), idleTimeoutMs: 30, prompt: "one", allowWorkerReuse: false });
    assert.equal(manager.activeWorkers, 1);
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(manager.activeWorkers, 0);
});
test("abort kills the live persistent worker and does not retain it", { skip: process.platform === "win32" }, async () => {
    const { executable, cwd } = await fakeAgy(`
    process.stdin.resume();
    setInterval(() => {}, 1000);
  `);
    const manager = new AgyTransportManager();
    const controller = new AbortController();
    const promise = manager.run({ ...base(executable, cwd), prompt: "slow", allowWorkerReuse: false, signal: controller.signal });
    setTimeout(() => controller.abort(), 30);
    await assert.rejects(promise, /aborted/i);
    assert.equal(manager.activeWorkers, 0);
});
test("warmup reuses the same process for the first allowWorkerReuse=false turn", { skip: process.platform === "win32" }, async () => {
    const markerDir = await mkdtemp(path.join(os.tmpdir(), "pi-agy-warmup-"));
    const marker = path.join(markerDir, "pids.txt");
    const { executable, cwd } = await fakeAgy(`
    import { appendFileSync } from "node:fs";
    appendFileSync(${JSON.stringify(marker)}, String(process.pid) + "\\n");
    let b = ""; process.stdin.setEncoding("utf8");
    process.stdin.on("data", c => { b += c; while (b.includes("\\n")) { const i=b.indexOf("\\n"); const line=b.slice(0,i); b=b.slice(i+1); if(!line.trim()) continue; console.log(JSON.stringify({event:"result",result:{conversation_id:"warm",status:"SUCCESS",response:"ok"}})); } });
  `);
    const manager = new AgyTransportManager();
    const opts = base(executable, cwd);
    await manager.warmup({ ...opts, allowWorkerReuse: true });
    assert.equal(manager.activeWorkers, 1);
    await manager.run({ ...opts, prompt: "hello", allowWorkerReuse: false });
    await manager.clear();
    const { readFile } = await import("node:fs/promises");
    const pids = (await readFile(marker, "utf8")).trim().split(/\s+/);
    assert.equal(pids.length, 1);
});
test("persistent keeps a reply when agy status=ERROR after a recovered tool failure", { skip: process.platform === "win32" }, async () => {
    const { executable, cwd } = await fakeAgy(`
    let b = ""; process.stdin.setEncoding("utf8");
    process.stdin.on("data", c => { b += c; while (b.includes("\\n")) { const i=b.indexOf("\\n"); const line=b.slice(0,i); b=b.slice(i+1); if(!line.trim()) continue;
      console.log(JSON.stringify({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "wrote it" } }));
      console.log(JSON.stringify({ event: "result", result: { conversation_id: "c", status: "ERROR", error: "invalid artifact path", response: "wrote it" } }));
    } });
  `);
    const manager = new AgyTransportManager();
    const result = await manager.run({ ...base(executable, cwd), prompt: "write", allowWorkerReuse: false });
    assert.equal(result.response, "wrote it");
    assert.equal(manager.activeWorkers, 1);
    await manager.clear();
});
//# sourceMappingURL=persistent.test.js.map