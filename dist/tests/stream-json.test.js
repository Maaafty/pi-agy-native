import test from "node:test";
import assert from "node:assert/strict";
import { AgyNdjsonDecoder, eventConversationId, normalizeUsage, progressDelta } from "../src/stream-json.js";
test("stream decoder preserves UTF-8 split across chunks and extracts terminal data", () => {
    const decoder = new AgyNdjsonDecoder();
    const lines = [
        JSON.stringify({ event: "init", conversation_id: "conv-1", init: { cwd: "/tmp" } }) + "\n",
        JSON.stringify({ event: "step_update", step_update: { conversation_id: "conv-1", step_type: "agent_response", text_delta: "你好🙂" } }) + "\n",
        JSON.stringify({ event: "result", result: { conversation_id: "conv-1", status: "SUCCESS", response: "你好🙂", usage: { input_tokens: 10, output_tokens: 4, thinking_tokens: 2, cache_read_tokens: 20, total_tokens: 14 } } }) + "\n",
    ].join("");
    const bytes = Buffer.from(lines, "utf8");
    const split = bytes.indexOf(Buffer.from("🙂")) + 2;
    const events = [...decoder.push(bytes.subarray(0, split)), ...decoder.push(bytes.subarray(split)), ...decoder.finish()];
    assert.equal(events.length, 3);
    assert.equal(eventConversationId(events[0]), "conv-1");
    const step = events[1];
    assert.equal(step?.event === "step_update" ? step.step_update?.text_delta : undefined, "你好🙂");
    const result = events[2];
    const usage = result?.event === "result" ? normalizeUsage(result.result?.usage) : normalizeUsage(undefined);
    assert.deepEqual(usage, { inputTokens: 10, outputTokens: 4, thinkingTokens: 2, cacheReadTokens: 20, totalTokens: 14 });
    assert.equal(decoder.malformedLines, 0);
});
test("stream decoder skips malformed lines without losing later result", () => {
    const decoder = new AgyNdjsonDecoder();
    const events = decoder.push(Buffer.from('not-json\n{"event":"result","result":{"status":"SUCCESS","response":"ok"}}\n'));
    assert.equal(decoder.malformedLines, 1);
    assert.equal(events.length, 1);
    assert.equal(events[0]?.event, "result");
});
test("progressDelta surfaces init and tool steps but not the final reply", () => {
    assert.equal(progressDelta({ event: "init" }), "starting…\n");
    assert.equal(progressDelta({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "hi" } }), undefined);
    assert.equal(progressDelta({ event: "step_update", step_update: { step_type: "user_input", state: "DONE" } }), "user_input DONE\n");
    assert.equal(progressDelta({ event: "step_update", step_update: { step_type: "tool_call", tool_info: { name: "read_file" } } }), "tool_call read_file\n");
});
//# sourceMappingURL=stream-json.test.js.map