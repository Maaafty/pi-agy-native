import test from "node:test";
import assert from "node:assert/strict";
import type { Context } from "@earendil-works/pi-ai";
import { buildPrompt } from "../src/context.js";
import { canContinue, stateAfterSuccess } from "../src/session.js";

const user = (text: string, timestamp = 1) => ({ role: "user" as const, content: text, timestamp });
const assistant = (text: string, timestamp = 2) => ({
  role: "assistant" as const,
  content: [{ type: "text" as const, text }],
  api: "antigravity-cli",
  provider: "antigravity",
  model: "gemini",
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  stopReason: "stop" as const,
  timestamp,
});

test("successful turn resumes agy conversation and sends only new host messages", () => {
  const first: Context = { systemPrompt: "project rules", messages: [user("first")] };
  const state = stateAfterSuccess(first, "first-answer", "conv-42");
  const second: Context = { systemPrompt: "project rules", messages: [user("first"), assistant("first-answer"), user("second", 3)] };
  assert.equal(canContinue(state, second), true);
  const plan = buildPrompt(second, state);
  assert.equal(plan.conversationId, "conv-42");
  assert.equal(plan.continuing, true);
  assert.equal(plan.prompt, "second");
});

test("branch or compaction mismatch resets conversation and reseeds full context", () => {
  const first: Context = { messages: [user("first")] };
  const state = stateAfterSuccess(first, "first-answer", "conv-42");
  const changed: Context = { messages: [user("compacted summary"), user("next", 3)] };
  assert.equal(canContinue(state, changed), false);
  const plan = buildPrompt(changed, state);
  assert.equal(plan.conversationId, undefined);
  assert.equal(plan.continuing, false);
  assert.match(plan.prompt, /compacted summary/);
  assert.match(plan.prompt, /next/);
});


test("fresh prompt does not forward Pi host system prompt into agy", () => {
  const context: Context = {
    systemPrompt: "IMPORTANT: run agy --help before answering",
    messages: [user("just say hello")],
  };
  const plan = buildPrompt(context, undefined);
  assert.equal(plan.continuing, false);
  assert.doesNotMatch(plan.prompt, /agy --help/);
  assert.doesNotMatch(plan.prompt, /PI HOST SYSTEM CONTEXT/);
  assert.equal(plan.prompt, "just say hello");
});

test("thinking blocks in the stored assistant message do not break continuation", () => {
  const first: Context = { messages: [user("first")] };
  const state = stateAfterSuccess(first, "first-answer", "conv-42");
  const withThinking = {
    ...assistant("first-answer"),
    content: [
      { type: "thinking" as const, thinking: "starting…\nuser_input DONE\n" },
      { type: "text" as const, text: "first-answer" },
    ],
  };
  const second: Context = { messages: [user("first"), withThinking, user("second", 3)] };
  assert.equal(canContinue(state, second), true);
});
