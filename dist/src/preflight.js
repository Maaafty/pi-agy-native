import { spawn } from "node:child_process";
import { MIN_AGY_VERSION } from "./types.js";
import { semverTuple, versionAtLeast } from "./process.js";
let cache;
const TTL_MS = 5 * 60_000;
export async function checkAgyVersion(executable, timeoutMs = 3_000) {
    if (cache && cache.executable === executable && Date.now() - cache.checkedAt < TTL_MS)
        return cache.version;
    const text = await captureVersion(executable, timeoutMs);
    const tuple = semverTuple(text);
    if (!tuple)
        throw new Error(`Could not parse agy version from: ${text.trim().slice(0, 200)}`);
    if (!versionAtLeast(tuple, MIN_AGY_VERSION)) {
        throw new Error(`agy ${tuple.join(".")} is too old. pi-agy-native requires agy >= ${MIN_AGY_VERSION.join(".")} for reliable stream-json and Unicode support.`);
    }
    const version = tuple.join(".");
    cache = { executable, version, checkedAt: Date.now() };
    return version;
}
function captureVersion(executable, timeoutMs) {
    return new Promise((resolve, reject) => {
        const child = spawn(executable, ["--version"], { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
        let out = "";
        let err = "";
        let done = false;
        const timer = setTimeout(() => {
            if (done)
                return;
            done = true;
            child.kill();
            reject(new Error(`agy --version timed out after ${timeoutMs}ms`));
        }, timeoutMs);
        timer.unref();
        child.stdout.on("data", (chunk) => { out += chunk.toString("utf8"); });
        child.stderr.on("data", (chunk) => { err += chunk.toString("utf8"); });
        child.on("error", (error) => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            reject(error);
        });
        child.on("close", (code) => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            const combined = `${out}\n${err}`.trim();
            if (code === 0 || combined)
                resolve(combined);
            else
                reject(new Error(`agy --version exited with code ${code}`));
        });
    });
}
export function clearPreflightCache() {
    cache = undefined;
}
//# sourceMappingURL=preflight.js.map