import path from "node:path";
export function runtimeConfig() {
    const workspace = path.resolve(process.env.PI_AGY_WORKSPACE?.trim() || process.cwd());
    const mode = parseMode(process.env.PI_AGY_MODE);
    const sandbox = parseBoolean(process.env.PI_AGY_SANDBOX, true);
    const skipPermissions = parseBoolean(process.env.PI_AGY_SKIP_PERMISSIONS, false);
    const printTimeout = process.env.PI_AGY_PRINT_TIMEOUT?.trim() || "30m";
    const hardTimeoutMs = parsePositiveInt(process.env.PI_AGY_HARD_TIMEOUT_MS, 35 * 60_000);
    const idleTimeoutMs = parsePositiveInt(process.env.PI_AGY_IDLE_TIMEOUT_MS, 10 * 60_000);
    const transport = parseTransport(process.env.PI_AGY_TRANSPORT);
    return { workspace, mode, sandbox, skipPermissions, printTimeout, hardTimeoutMs, idleTimeoutMs, transport };
}
function parseMode(value) {
    const normalized = value?.trim().toLowerCase();
    if (normalized === "plan" || normalized === "default" || normalized === "accept-edits")
        return normalized;
    return "accept-edits";
}
function parseBoolean(value, fallback) {
    if (value === undefined)
        return fallback;
    const normalized = value.trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(normalized))
        return true;
    if (["0", "false", "no", "off"].includes(normalized))
        return false;
    return fallback;
}
function parsePositiveInt(value, fallback) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : fallback;
}
function parseTransport(value) {
    const normalized = value?.trim().toLowerCase();
    if (normalized === "persistent" || normalized === "oneshot")
        return normalized;
    return "auto";
}
//# sourceMappingURL=config.js.map