import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { terminateProcessTree } from "./process.js";
import { AgyNdjsonDecoder, eventConversationId, normalizeUsage, progressDelta, type AgyStreamEvent } from "./stream-json.js";
import type { AgyRunOptions, AgyRunResult, AgyUsage } from "./types.js";

const STDERR_LIMIT = 16 * 1024;

export type AgyInputSchema = "sdk-user" | "prompt-object";

export interface PersistentWorkerOptions extends Omit<AgyRunOptions,
  "prompt" | "signal" | "onConversationId" | "onTextDelta" | "onProgress" | "onUsage" | "hardTimeoutMs"
> {
  inputSchema: AgyInputSchema;
  onClose?: (worker: AgyPersistentWorker) => void;
}

export class PersistentUnavailableError extends Error {
  readonly safeToRetry: boolean;

  constructor(message: string, safeToRetry: boolean) {
    super(message);
    this.name = "PersistentUnavailableError";
    this.safeToRetry = safeToRetry;
  }
}

interface ActiveTurn {
  response: string;
  finalResponse: string;
  finalStatus: string;
  finalError: string;
  conversationId?: string;
  usage: AgyUsage;
  malformedBefore: number;
  sawTurnEvent: boolean;
  settled: boolean;
  stderrAtStart: number;
  lastProgress?: string;
  options: Pick<AgyRunOptions, "signal" | "onConversationId" | "onTextDelta" | "onProgress" | "onUsage" | "hardTimeoutMs">;
  resolve: (value: AgyRunResult) => void;
  reject: (error: Error) => void;
  hardTimer?: any;
  abortHandler?: () => void;
}

export function buildPersistentAgyArgs(options: Pick<PersistentWorkerOptions,
  "model" | "effort" | "mode" | "sandbox" | "skipPermissions" | "printTimeout" | "conversationId" | "workspace"
>): string[] {
  const args = [
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--model",
    options.model.id,
    "--mode",
    options.mode,
    "--print-timeout",
    options.printTimeout,
    "--add-dir",
    options.workspace,
  ];
  if (options.effort) args.push("--effort", options.effort);
  if (options.conversationId) args.push("--conversation", options.conversationId);
  if (options.sandbox) args.push("--sandbox");
  if (options.skipPermissions) args.push("--dangerously-skip-permissions");
  return args;
}

export function encodeStreamInputPrompt(prompt: string, _schema: AgyInputSchema = "sdk-user"): string {
  return `${JSON.stringify({ event: "user", message: { content: prompt } })}\n`;
}

export class AgyPersistentWorker {
  readonly child: ChildProcessWithoutNullStreams;
  readonly signature: string;
  readonly inputSchema: AgyInputSchema;
  readonly initialConversationId?: string;

  #decoder = new AgyNdjsonDecoder();
  #turn?: ActiveTurn;
  #stderr = "";
  #closed = false;
  #closing = false;
  #conversationId?: string;
  #onClose?: (worker: AgyPersistentWorker) => void;
  #completedTurns = 0;

  constructor(readonly launch: PersistentWorkerOptions) {
    this.inputSchema = launch.inputSchema;
    this.initialConversationId = launch.conversationId;
    this.#conversationId = launch.conversationId;
    this.signature = persistentSignature(launch);
    const args = buildPersistentAgyArgs(launch);
    this.child = spawn(launch.executable, args, {
      cwd: launch.workspace,
      env: process.env,
      shell: false,
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"],
    }) as ChildProcessWithoutNullStreams;
    this.#onClose = launch.onClose;

    this.child.stdout.on("data", (chunk: Buffer) => {
      for (const event of this.#decoder.push(chunk)) this.#onEvent(event);
    });
    this.child.stderr.on("data", (chunk: Buffer) => this.#appendStderr(chunk));
    this.child.once("error", (error: Error) => {
      this.#handleExit(new PersistentUnavailableError(`Failed to spawn persistent agy: ${error.message}`, !this.#turn?.sawTurnEvent));
    });
    this.child.once("close", (code: number | null) => {
      for (const event of this.#decoder.finish()) this.#onEvent(event);
      if (!this.#closed) {
        const suffix = this.#stderrForTurn().trim();
        const message = suffix || `persistent agy exited unexpectedly (code ${code ?? "unknown"})`;
        this.#handleExit(new PersistentUnavailableError(message, !this.#turn?.sawTurnEvent));
      }
    });
  }

  get pid(): number | undefined { return this.child.pid; }
  get closed(): boolean { return this.#closed; }
  get busy(): boolean { return !!this.#turn; }
  get hasCompletedTurn(): boolean { return this.#completedTurns > 0; }

  async runTurn(
    prompt: string,
    options: Pick<AgyRunOptions, "signal" | "onConversationId" | "onTextDelta" | "onProgress" | "onUsage" | "hardTimeoutMs">,
  ): Promise<AgyRunResult> {
    if (this.#closed) throw new PersistentUnavailableError("persistent agy worker is closed", true);
    if (this.#turn) throw new Error("persistent agy worker already has an active turn");
    if (options.signal?.aborted) throw new DOMException("Antigravity request aborted", "AbortError");

    return new Promise<AgyRunResult>((resolve, reject) => {
      const turn: ActiveTurn = {
        response: "",
        finalResponse: "",
        finalStatus: "",
        finalError: "",
        conversationId: this.#conversationId,
        usage: normalizeUsage(undefined),
        malformedBefore: this.#decoder.malformedLines,
        sawTurnEvent: false,
        settled: false,
        stderrAtStart: this.#stderr.length,
        options,
        resolve,
        reject,
      };
      this.#turn = turn;

      const abort = () => {
        if (turn.settled) return;
        const error = new DOMException("Antigravity request aborted", "AbortError");
        this.#rejectTurn(error);
        void this.close();
      };
      turn.abortHandler = abort;
      options.signal?.addEventListener("abort", abort, { once: true });

      turn.hardTimer = setTimeout(() => {
        if (turn.settled) return;
        this.#rejectTurn(new Error(`Antigravity request exceeded hard timeout (${Math.round(options.hardTimeoutMs / 1000)}s)`));
        void this.close();
      }, options.hardTimeoutMs);
      turn.hardTimer.unref();

      const line = encodeStreamInputPrompt(prompt, this.inputSchema);
      this.child.stdin.write(line, "utf8", (error?: Error | null) => {
        if (!error || turn.settled) return;
        this.#rejectTurn(new PersistentUnavailableError(`Failed to write prompt to persistent agy: ${error.message}`, !turn.sawTurnEvent));
        void this.close();
      });
    });
  }

  async close(): Promise<void> {
    if (this.#closing || this.#closed) return;
    this.#closing = true;
    try {
      if (this.#turn && !this.#turn.settled) {
        this.#rejectTurn(new Error("persistent agy worker was closed"));
      }
      if (this.child.exitCode === null) await terminateProcessTree(this.child, 250);
    } finally {
      this.#closed = true;
      this.#closing = false;
      this.#onClose?.(this);
    }
  }

  #appendStderr(chunk: Buffer): void {
    const text = chunk.toString("utf8");
    this.#stderr += text;
    if (this.#stderr.length > STDERR_LIMIT) this.#stderr = this.#stderr.slice(-STDERR_LIMIT);
  }

  #stderrForTurn(): string {
    const turn = this.#turn;
    if (!turn) return this.#stderr;
    // stderr is bounded and may have shifted, so this is intentionally best
    // effort. It is diagnostics only and never used as protocol state.
    if (turn.stderrAtStart <= this.#stderr.length) return this.#stderr.slice(turn.stderrAtStart);
    return this.#stderr;
  }

  #onEvent(event: AgyStreamEvent): void {
    const turn = this.#turn;
    if (!turn || turn.settled) return;
    if (event.event === "step_update" || event.event === "result") turn.sawTurnEvent = true;

    const progress = progressDelta(event);
    if (progress && progress !== turn.lastProgress) {
      turn.lastProgress = progress;
      turn.options.onProgress?.(progress);
    }

    const id = eventConversationId(event);
    if (id && id !== turn.conversationId) {
      turn.conversationId = id;
      this.#conversationId = id;
      turn.options.onConversationId?.(id);
    }

    if (event.event === "step_update" && event.step_update) {
      const step = event.step_update;
      if (step.step_type === "agent_response" && typeof step.text_delta === "string" && step.text_delta) {
        turn.response += step.text_delta;
        turn.options.onTextDelta?.(step.text_delta);
      }
      if (step.usage) {
        turn.usage = normalizeUsage(step.usage);
        turn.options.onUsage?.(turn.usage);
      }
      return;
    }

    if (event.event !== "result" || !event.result) return;
    turn.finalStatus = typeof event.result.status === "string" ? event.result.status : "";
    turn.finalError = typeof event.result.error === "string" ? event.result.error : "";
    turn.finalResponse = typeof event.result.response === "string" ? event.result.response : "";
    if (event.result.usage) {
      turn.usage = normalizeUsage(event.result.usage);
      turn.options.onUsage?.(turn.usage);
    }

    if (turn.finalStatus && turn.finalStatus !== "SUCCESS") {
      this.#rejectTurn(new Error(turn.finalError || this.#stderrForTurn().trim() || `agy reported ${turn.finalStatus}`));
      return;
    }

    if (!turn.response && turn.finalResponse) {
      turn.response = turn.finalResponse;
      turn.options.onTextDelta?.(turn.finalResponse);
    }
    if (!turn.response) {
      this.#rejectTurn(new Error(this.#stderrForTurn().trim() || "agy returned an empty response"));
      return;
    }

    this.#resolveTurn({
      conversationId: turn.conversationId,
      response: turn.response,
      usage: turn.usage,
      malformedLines: this.#decoder.malformedLines - turn.malformedBefore,
    });
  }

  #resolveTurn(result: AgyRunResult): void {
    const turn = this.#turn;
    if (!turn || turn.settled) return;
    turn.settled = true;
    this.#completedTurns += 1;
    this.#cleanupTurn(turn);
    this.#turn = undefined;
    turn.resolve(result);
  }

  #rejectTurn(error: Error): void {
    const turn = this.#turn;
    if (!turn || turn.settled) return;
    turn.settled = true;
    this.#cleanupTurn(turn);
    this.#turn = undefined;
    turn.reject(error);
  }

  #cleanupTurn(turn: ActiveTurn): void {
    if (turn.hardTimer) clearTimeout(turn.hardTimer);
    if (turn.abortHandler) turn.options.signal?.removeEventListener("abort", turn.abortHandler);
  }

  #handleExit(error: Error): void {
    if (this.#closed) return;
    this.#closed = true;
    if (this.#turn && !this.#turn.settled) this.#rejectTurn(error);
    this.#onClose?.(this);
  }
}

export function persistentSignature(options: Pick<PersistentWorkerOptions,
  "executable" | "workspace" | "model" | "effort" | "mode" | "sandbox" | "skipPermissions" | "printTimeout" | "inputSchema"
>): string {
  return JSON.stringify({
    executable: options.executable,
    workspace: options.workspace,
    model: options.model.id,
    effort: options.effort ?? null,
    mode: options.mode,
    sandbox: options.sandbox,
    skipPermissions: options.skipPermissions,
    printTimeout: options.printTimeout,
    inputSchema: options.inputSchema,
  });
}
