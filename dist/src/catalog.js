import { spawn } from "node:child_process";
import { API_ID, BASE_URL, PROVIDER_ID } from "./types.js";
const ZERO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const EFFORTS = new Set(["low", "medium", "high"]);
const FALLBACK = [
    model("gemini-3.7-flash", "Gemini 3.7 Flash", ["low", "medium", "high"]),
    model("gemini-3.6-flash", "Gemini 3.6 Flash", ["low", "medium", "high"]),
    model("gemini-3.5-flash", "Gemini 3.5 Flash", ["low", "medium", "high"]),
    model("gemini-3.1-pro", "Gemini 3.1 Pro", ["low", "high"]),
    model("claude-sonnet-4-6", "Claude Sonnet 4.6 (Thinking)", [], 200_000),
    model("claude-opus-4-6-thinking", "Claude Opus 4.6 (Thinking)", [], 200_000),
    model("gpt-oss-120b", "GPT-OSS 120B", ["medium"], 128_000, 32_000),
];
function model(id, displayName, supportedEfforts, contextWindow = 1_048_576, maxTokens = 65_536) {
    return { id, displayName, supportedEfforts, contextWindow, maxTokens, reasoning: supportedEfforts.length > 0 };
}
export function fallbackCatalog() {
    return FALLBACK.map((entry) => ({ ...entry, supportedEfforts: [...entry.supportedEfforts] }));
}
export function parseModelRows(output) {
    const grouped = new Map();
    for (const rawLine of output.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line)
            continue;
        const [slug, ...labelParts] = line.split(/\s+/);
        if (!slug || !/^[a-z0-9][a-z0-9._-]*$/i.test(slug))
            continue;
        const suffix = slug.match(/-(low|medium|high)$/i);
        const effort = suffix?.[1]?.toLowerCase();
        const base = effort && EFFORTS.has(effort) ? slug.slice(0, -(effort.length + 1)) : slug;
        const label = labelParts.join(" ").trim();
        const current = grouped.get(base) ?? { label: stripEffortLabel(label) || humanize(base), efforts: new Set() };
        if (label && (!current.label || current.label === humanize(base))) {
            current.label = stripEffortLabel(label);
        }
        if (effort && EFFORTS.has(effort))
            current.efforts.add(effort);
        grouped.set(base, current);
    }
    return [...grouped.entries()]
        .map(([id, value]) => descriptorFor(id, value.label, [...value.efforts].sort((a, b) => effortRank(a) - effortRank(b))))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
}
function effortRank(effort) { return effort === "low" ? 0 : effort === "medium" ? 1 : 2; }
function descriptorFor(id, label, efforts) {
    const lower = id.toLowerCase();
    if (lower.includes("claude"))
        return model(id, label, efforts, 200_000, 65_536);
    if (lower.includes("gpt-oss"))
        return model(id, label, efforts, 128_000, 32_000);
    return model(id, label, efforts);
}
function stripEffortLabel(label) {
    return label.replace(/\s*\((Low|Medium|High)\)\s*$/i, "").trim();
}
function humanize(id) {
    return id
        .split("-")
        .map((part) => {
        if (/^gpt$/i.test(part))
            return "GPT";
        if (/^oss$/i.test(part))
            return "OSS";
        if (/^gemini$/i.test(part))
            return "Gemini";
        if (/^claude$/i.test(part))
            return "Claude";
        return /^\d/.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1);
    })
        .join(" ");
}
export async function discoverModels(executable, timeoutMs = 30_000) {
    const output = await capture(executable, ["--output-format", "json", "models"], timeoutMs);
    const parsed = parseModelsEnvelope(output);
    if (parsed.length === 0)
        throw new Error("agy models returned an empty model catalog");
    return parsed;
}
export function parseModelsEnvelope(output) {
    let value;
    try {
        value = JSON.parse(output);
    }
    catch (error) {
        throw new Error(`agy models returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!value || typeof value !== "object")
        throw new Error("agy models JSON envelope is not an object");
    const root = value;
    if (root.status !== "SUCCESS")
        throw new Error(`agy models returned status ${String(root.status)}`);
    const command = root.command;
    if (!command || command.name !== "models")
        throw new Error("agy models JSON envelope has an unexpected command");
    const data = command.data;
    if (!data || !Array.isArray(data.models))
        throw new Error("agy models JSON envelope has no command.data.models array");
    const rows = data.models
        .filter((entry) => !!entry && typeof entry === "object")
        .map((entry) => {
        const id = typeof entry.id === "string" ? entry.id.trim() : "";
        const label = typeof entry.label === "string" ? entry.label.trim() : "";
        return id ? `${id}\t${label}` : "";
    })
        .filter(Boolean)
        .join("\n");
    return parseModelRows(rows);
}
function capture(executable, args, timeoutMs) {
    return new Promise((resolve, reject) => {
        const child = spawn(executable, args, { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        let settled = false;
        const timer = setTimeout(() => {
            if (settled)
                return;
            settled = true;
            child.kill();
            reject(new Error(`agy ${args.join(" ")} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
        timer.unref();
        child.stdout.on("data", (chunk) => { stdout += chunk.toString("utf8"); });
        child.stderr.on("data", (chunk) => { stderr += chunk.toString("utf8"); });
        child.on("error", (error) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            reject(error);
        });
        child.on("close", (code) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            if (code === 0)
                resolve(stdout);
            else
                reject(new Error(stderr.trim() || `agy exited with code ${code}`));
        });
    });
}
export function thinkingLevelMap(supported) {
    if (supported.length === 0)
        return undefined;
    const has = (effort) => supported.includes(effort);
    return {
        off: null,
        minimal: has("low") ? "low" : has("medium") ? "medium" : "high",
        low: has("low") ? "low" : has("medium") ? "medium" : "high",
        medium: has("medium") ? "medium" : has("high") ? "high" : "low",
        high: has("high") ? "high" : has("medium") ? "medium" : "low",
        xhigh: has("high") ? "high" : has("medium") ? "medium" : "low",
        max: has("high") ? "high" : has("medium") ? "medium" : "low",
    };
}
export function toPiModels(catalog) {
    return catalog.map((entry) => ({
        id: entry.id,
        name: `Antigravity · ${entry.displayName}`,
        api: API_ID,
        provider: PROVIDER_ID,
        baseUrl: BASE_URL,
        reasoning: entry.reasoning,
        thinkingLevelMap: thinkingLevelMap(entry.supportedEfforts),
        input: ["text"],
        cost: ZERO_COST,
        contextWindow: entry.contextWindow,
        maxTokens: entry.maxTokens,
    }));
}
//# sourceMappingURL=catalog.js.map