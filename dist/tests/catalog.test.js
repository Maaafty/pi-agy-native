import test from "node:test";
import assert from "node:assert/strict";
import { parseModelRows, parseModelsEnvelope, thinkingLevelMap } from "../src/catalog.js";
import { desiredEffort } from "../src/types.js";
test("parseModelRows groups model effort variants", () => {
    const rows = `
 gemini-3.7-flash-high\tGemini 3.7 Flash (High)
 gemini-3.7-flash-medium\tGemini 3.7 Flash (Medium)
 gemini-3.7-flash-low\tGemini 3.7 Flash (Low)
 gemini-3.1-pro-high\tGemini 3.1 Pro (High)
 gemini-3.1-pro-low\tGemini 3.1 Pro (Low)
 claude-sonnet-4-6\tClaude Sonnet 4.6
 `;
    const models = parseModelRows(rows);
    const flash = models.find((m) => m.id === "gemini-3.7-flash");
    const pro = models.find((m) => m.id === "gemini-3.1-pro");
    const sonnet = models.find((m) => m.id === "claude-sonnet-4-6");
    assert.deepEqual(flash?.supportedEfforts, ["low", "medium", "high"]);
    assert.equal(flash?.displayName, "Gemini 3.7 Flash");
    assert.deepEqual(pro?.supportedEfforts, ["low", "high"]);
    assert.deepEqual(sonnet?.supportedEfforts, []);
    assert.equal(sonnet?.contextWindow, 200_000);
});
test("effort mapping clamps medium to high for pro-style low/high models", () => {
    const supported = ["low", "high"];
    assert.equal(desiredEffort("low", supported), "low");
    assert.equal(desiredEffort("medium", supported), "high");
    assert.equal(desiredEffort("max", supported), "high");
    const map = thinkingLevelMap(supported);
    assert.equal(map?.off, null);
    assert.equal(map?.medium, "high");
});
test("parseModelsEnvelope reads agy 1.1.12+ machine-readable model catalog", () => {
    const envelope = JSON.stringify({
        status: "SUCCESS",
        command: {
            name: "models",
            data: { models: [
                    { id: "gemini-3.1-pro-high", label: "Gemini 3.1 Pro (High)" },
                    { id: "gemini-3.1-pro-low", label: "Gemini 3.1 Pro (Low)" },
                    { id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6 (Thinking)" }
                ] }
        }
    });
    const models = parseModelsEnvelope(envelope);
    assert.deepEqual(models.find((m) => m.id === "gemini-3.1-pro")?.supportedEfforts, ["low", "high"]);
    assert.equal(models.find((m) => m.id === "claude-sonnet-4-6")?.displayName, "Claude Sonnet 4.6 (Thinking)");
});
//# sourceMappingURL=catalog.test.js.map