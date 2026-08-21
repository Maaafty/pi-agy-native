import test from "node:test";
import assert from "node:assert/strict";
import { buildAgyArgs } from "../src/runner.js";
const model = {
    id: "gemini-3.1-pro",
    displayName: "Gemini 3.1 Pro",
    supportedEfforts: ["low", "high"],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    reasoning: true,
};
test("agy args use official stream-json, conversation resume, sandbox and no permission bypass by default", () => {
    const args = buildAgyArgs({
        model,
        effort: "high",
        mode: "accept-edits",
        sandbox: true,
        skipPermissions: false,
        printTimeout: "30m",
        conversationId: "conv-1",
        workspace: "/repo",
        prompt: "fix it",
    });
    assert.deepEqual(args.slice(0, 4), ["-p", "fix it", "--output-format", "stream-json"]);
    assert.ok(args.includes("--conversation"));
    assert.ok(args.includes("conv-1"));
    assert.ok(args.includes("--sandbox"));
    assert.equal(args.includes("--dangerously-skip-permissions"), false);
    assert.deepEqual(args.slice(args.indexOf("--model"), args.indexOf("--model") + 4), ["--model", "gemini-3.1-pro", "--mode", "accept-edits"]);
});
//# sourceMappingURL=runner.test.js.map