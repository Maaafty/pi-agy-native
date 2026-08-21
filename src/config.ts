import path from "node:path";
import type { AgyMode, AgyTransportMode } from "./types.js";

export interface RuntimeConfig {
  workspace: string;
  mode: AgyMode;
  sandbox: boolean;
  skipPermissions: boolean;
  printTimeout: string;
  hardTimeoutMs: number;
  idleTimeoutMs: number;
  transport: AgyTransportMode;
}

export function runtimeConfig(): RuntimeConfig {
  const workspace = path.resolve(process.env.PI_AGY_WORKSPACE?.trim() || process.cwd());
  const mode = parseMode(process.env.PI_AGY_MODE);
  const sandbox = parseBoolean(process.env.PI_AGY_SANDBOX, true);
  // agy print/headless auto-denies prompts; --mode accept-edits is ignored in -p.
  const skipPermissions = parseBoolean(process.env.PI_AGY_SKIP_PERMISSIONS, true);
  const printTimeout = process.env.PI_AGY_PRINT_TIMEOUT?.trim() || "30m";
  const hardTimeoutMs = parsePositiveInt(process.env.PI_AGY_HARD_TIMEOUT_MS, 35 * 60_000);
  const idleTimeoutMs = parsePositiveInt(process.env.PI_AGY_IDLE_TIMEOUT_MS, 10 * 60_000);
  const transport = parseTransport(process.env.PI_AGY_TRANSPORT);
  return { workspace, mode, sandbox, skipPermissions, printTimeout, hardTimeoutMs, idleTimeoutMs, transport };
}

function parseMode(value: string | undefined): AgyMode {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "plan" || normalized === "default" || normalized === "accept-edits") return normalized;
  return "accept-edits";
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : fallback;
}

function parseTransport(value: string | undefined): AgyTransportMode {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "persistent" || normalized === "oneshot") return normalized;
  return "auto";
}
