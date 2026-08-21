import { AgyPersistentWorker, PersistentUnavailableError, persistentSignature, type AgyInputSchema } from "./persistent.js";
import { runAgy } from "./runner.js";
import type { AgyRunOptions, AgyRunResult, AgyTransportMode } from "./types.js";

interface WorkerEntry {
  worker: AgyPersistentWorker;
  idleTimer?: any;
}

export interface TransportRunOptions extends AgyRunOptions {
  sessionKey: string;
  transport: AgyTransportMode;
  idleTimeoutMs: number;
  allowWorkerReuse: boolean;
  inputSchema?: AgyInputSchema;
}

export type TransportWarmupOptions = Omit<TransportRunOptions, "prompt" | "signal" | "onConversationId" | "onTextDelta" | "onProgress" | "onUsage" | "hardTimeoutMs">;

export class AgyTransportManager {
  #workers = new Map<string, WorkerEntry>();
  #persistentDisabled = new Set<string>();
  #schemaCache = new Map<string, AgyInputSchema>();

  get activeWorkers(): number { return this.#workers.size; }

  async run(options: TransportRunOptions): Promise<AgyRunResult> {
    if (options.transport === "oneshot") return runAgy(options);

    const capabilityKey = options.executable;
    if (options.transport === "auto" && this.#persistentDisabled.has(capabilityKey)) {
      return runAgy(options);
    }

    const schemas = this.#schemaCandidates(capabilityKey, options.inputSchema);
    let lastSafeError: Error | undefined;
    for (const inputSchema of schemas) {
      try {
        const result = await this.#runPersistent({ ...options, inputSchema });
        this.#schemaCache.set(capabilityKey, inputSchema);
        return result;
      } catch (error) {
        const retryable = error instanceof PersistentUnavailableError && error.safeToRetry;
        if (!retryable) throw error;
        lastSafeError = error instanceof Error ? error : new Error(String(error));
        await this.invalidate(options.sessionKey);
      }
    }

    if (options.transport === "persistent") {
      throw lastSafeError ?? new Error("agy persistent stream-json transport is unavailable");
    }

    // Every persistent candidate failed before agy emitted any event, so the
    // request is known not to have entered the agent loop. One-shot retry is
    // safe here. Never retry after init/step/result because a coding action
    // could otherwise execute twice.
    this.#persistentDisabled.add(capabilityKey);
    return runAgy(options);
  }

  async warmup(options: TransportWarmupOptions): Promise<void> {
    if (options.transport === "oneshot") return;
    if (this.#persistentDisabled.has(options.executable)) return;
    const inputSchema = options.inputSchema ?? this.#schemaCache.get(options.executable) ?? "sdk-user";
    const entry = await this.#ensureWorker({ ...options, inputSchema, allowWorkerReuse: true });
    this.#scheduleIdle(options.sessionKey, entry, options.idleTimeoutMs);
  }

  async invalidate(key: string): Promise<void> {
    const entry = this.#workers.get(key);
    if (!entry) return;
    this.#workers.delete(key);
    if (entry.idleTimer) clearTimeout(entry.idleTimer);
    await entry.worker.close();
  }

  async clear(): Promise<void> {
    const entries = [...this.#workers.values()];
    this.#workers.clear();
    for (const entry of entries) {
      if (entry.idleTimer) clearTimeout(entry.idleTimer);
    }
    await Promise.all(entries.map((entry) => entry.worker.close().catch(() => {})));
    this.#persistentDisabled.clear();
    this.#schemaCache.clear();
  }

  #schemaCandidates(capabilityKey: string, forced?: AgyInputSchema): AgyInputSchema[] {
    if (forced) return [forced];
    const cached = this.#schemaCache.get(capabilityKey);
    const all: AgyInputSchema[] = cached
      ? [cached, "sdk-user", "prompt-object"]
      : ["sdk-user", "prompt-object"];
    return all.filter((value, index) => all.indexOf(value) === index);
  }

  #scheduleIdle(key: string, entry: WorkerEntry, idleTimeoutMs: number): void {
    if (entry.idleTimer) clearTimeout(entry.idleTimer);
    entry.idleTimer = setTimeout(() => {
      if (this.#workers.get(key) !== entry || entry.worker.busy) return;
      this.#workers.delete(key);
      void entry.worker.close();
    }, idleTimeoutMs);
    entry.idleTimer.unref();
  }

  async #ensureWorker(options: TransportWarmupOptions & { inputSchema: AgyInputSchema }): Promise<WorkerEntry> {
    const desiredSignature = persistentSignature(options);
    let entry = this.#workers.get(options.sessionKey);
    const stale = !!entry && (
      entry.worker.closed
      || entry.worker.signature !== desiredSignature
      || (!options.allowWorkerReuse && entry.worker.hasCompletedTurn)
    );
    if (stale) {
      await this.invalidate(options.sessionKey);
      entry = undefined;
    }
    if (!entry) {
      const worker = new AgyPersistentWorker({
        executable: options.executable,
        workspace: options.workspace,
        model: options.model,
        effort: options.effort,
        mode: options.mode,
        sandbox: options.sandbox,
        skipPermissions: options.skipPermissions,
        printTimeout: options.printTimeout,
        conversationId: options.conversationId,
        inputSchema: options.inputSchema,
        onClose: (closed) => {
          const current = this.#workers.get(options.sessionKey);
          if (current?.worker === closed) {
            if (current.idleTimer) clearTimeout(current.idleTimer);
            this.#workers.delete(options.sessionKey);
          }
        },
      });
      entry = { worker };
      this.#workers.set(options.sessionKey, entry);
    }
    return entry;
  }

  async #runPersistent(options: TransportRunOptions & { inputSchema: AgyInputSchema }): Promise<AgyRunResult> {
    const entry = await this.#ensureWorker(options);
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer);
      entry.idleTimer = undefined;
    }

    try {
      const result = await entry.worker.runTurn(options.prompt, {
        signal: options.signal,
        hardTimeoutMs: options.hardTimeoutMs,
        onConversationId: options.onConversationId,
        onTextDelta: options.onTextDelta,
        onProgress: options.onProgress,
        onUsage: options.onUsage,
      });
      this.#scheduleIdle(options.sessionKey, entry, options.idleTimeoutMs);
      return result;
    } catch (error) {
      // Any failed or aborted turn may have partially mutated the agy
      // conversation. Drop the live worker so the next Pi turn can reseed or
      // resume from the last *successful* host binding only.
      await this.invalidate(options.sessionKey);
      throw error;
    }
  }
}
