import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
export function locateAgyBinary() {
    const override = process.env.AGY_BIN?.trim();
    if (override)
        return override;
    const executableNames = process.platform === "win32" ? ["agy.exe", "agy.cmd", "agy.bat", "agy"] : ["agy"];
    const pathEntries = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
    for (const directory of pathEntries) {
        for (const name of executableNames) {
            const candidate = path.join(directory, name);
            if (existsSync(candidate))
                return candidate;
        }
    }
    const known = process.platform === "win32"
        ? [path.join(process.env.LOCALAPPDATA ?? "", "agy", "bin", "agy.exe")]
        : [path.join(os.homedir(), ".local", "bin", "agy")];
    return known.find((candidate) => candidate && existsSync(candidate));
}
export async function terminateProcessTree(child, graceMs = 1_500) {
    if (child.exitCode !== null || child.killed)
        return;
    const pid = child.pid;
    if (!pid) {
        child.kill("SIGTERM");
        return;
    }
    if (process.platform === "win32") {
        await new Promise((resolve) => {
            const killer = spawn("taskkill", ["/PID", String(pid), "/T", "/F"], {
                shell: false,
                windowsHide: true,
                stdio: "ignore",
            });
            killer.once("close", () => resolve());
            killer.once("error", () => {
                child.kill();
                resolve();
            });
        });
        return;
    }
    try {
        process.kill(-pid, "SIGTERM");
    }
    catch {
        try {
            child.kill("SIGTERM");
        }
        catch { }
    }
    await new Promise((resolve) => setTimeout(resolve, graceMs));
    if (child.exitCode === null) {
        try {
            process.kill(-pid, "SIGKILL");
        }
        catch {
            try {
                child.kill("SIGKILL");
            }
            catch { }
        }
    }
}
export function semverTuple(text) {
    const match = text.match(/\b(\d+)\.(\d+)\.(\d+)\b/);
    if (!match)
        return undefined;
    return [Number(match[1]), Number(match[2]), Number(match[3])];
}
export function versionAtLeast(actual, minimum) {
    for (let i = 0; i < Math.max(actual.length, minimum.length); i++) {
        const a = actual[i] ?? 0;
        const b = minimum[i] ?? 0;
        if (a > b)
            return true;
        if (a < b)
            return false;
    }
    return true;
}
//# sourceMappingURL=process.js.map