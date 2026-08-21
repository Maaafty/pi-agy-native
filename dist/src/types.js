export const PROVIDER_ID = "antigravity";
export const API_ID = "antigravity-cli";
export const BASE_URL = "local://agy";
export const MIN_AGY_VERSION = [1, 1, 15];
export function desiredEffort(level, supported) {
    if (supported.length === 0)
        return undefined;
    const has = (value) => supported.includes(value);
    if (!level) {
        if (has("high"))
            return "high";
        if (has("medium"))
            return "medium";
        return supported[0];
    }
    if (level === "minimal" || level === "low") {
        if (has("low"))
            return "low";
        if (has("medium"))
            return "medium";
        return "high";
    }
    if (level === "medium") {
        if (has("medium"))
            return "medium";
        if (has("high"))
            return "high";
        return "low";
    }
    if (has("high"))
        return "high";
    if (has("medium"))
        return "medium";
    return "low";
}
//# sourceMappingURL=types.js.map