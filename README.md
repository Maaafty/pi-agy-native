# pi-agy-native

Native Pi model provider backed by the **official Google Antigravity CLI (`agy`)**.

`0.2.0` changes the transport architecture: on `agy >= 1.1.15`, each compatible Pi session can keep one official `agy` print-mode driver alive and exchange newline-delimited JSON over stdin/stdout. This removes the repeated CLI cold-start cost from every follow-up turn while preserving a safe one-shot fallback.

```text
Pi /model
   ↓
pi-agy-native
   ↓
per-session transport manager
   ├─ preferred: persistent official agy >= 1.1.15
   │      stdin  --input-format stream-json
   │      stdout --output-format stream-json
   │      one process, multiple turns
   │
   └─ safe fallback: one-shot official agy -p <prompt>
          --output-format stream-json
          --conversation <id>
   ↓
Google Antigravity / Google AI Pro quota
```

The official Antigravity 1.1.15 changelog describes `--input-format stream-json` as a print-mode driver interface that reads NDJSON prompts from stdin and runs one turn per message in a single conversation. That is the primary transport used by this release.

The provider intentionally treats `agy` as the protocol and credential boundary. It does **not** read or copy Antigravity OAuth credentials, call private Google endpoints directly, patch Pi core, poll Antigravity databases, or reverse-engineer protobuf records.

## Status

`0.2.0` is the first performance-oriented integration release. The one-shot path has been live-tested with `agy 1.1.16`; the persistent driver is guarded by protocol negotiation, lifecycle checks, and a safe fallback because the exact inbound NDJSON envelope is only minimally documented upstream.

Implemented:

- Native Pi `Provider` registered as `antigravity`; models appear directly in `/model`
- Official `agy --output-format stream-json`
- Preferred persistent driver via official `--input-format stream-json` on `agy >= 1.1.15`
- One persistent `agy` worker per compatible Pi session instead of one process per turn
- Machine-readable `agy --output-format json models` discovery
- Gemini effort variants grouped into one Pi model with Pi thinking-level → `--effort` mapping
- Fallback catalog includes Gemini 3.7 Flash, 3.6 Flash, 3.5 Flash, 3.1 Pro, Claude 4.6 models, and GPT-OSS 120B
- Conversation continuity across turns
- Pi history fingerprinting: branch/compaction/rewritten history never blindly reuses a divergent `agy` worker
- Worker restart on model, effort, workspace, runtime-mode, sandbox, or protocol changes
- Failed/aborted turns invalidate the worker so a potentially mutated agent session is not reused
- Automatic idle cleanup (10 minutes by default)
- Real token usage: input, output, thinking, cache-read, total
- UTF-8-safe streaming for Chinese/emoji
- Abort, hard timeout, stderr diagnostics, Unix process-group cleanup, Windows process-tree cleanup
- `--sandbox` enabled by default
- `--dangerously-skip-permissions` **enabled by default** (agy print/headless cannot prompt; `--mode accept-edits` is ignored in `-p`)
- Zero runtime npm dependencies

Important limitations:

- `agy` is a **full coding agent**, not a stateless LLM. Its own read/edit/shell/search tools execute inside the official `agy` process. They are not re-emitted as executable Pi tool calls, which avoids double execution.
- Pi extension tools are not forwarded into Antigravity.
- Pi's host `systemPrompt` is intentionally not copied wholesale into `agy`; doing so mixes two agent harnesses and can produce conflicting tool instructions. Conversation content is synchronized instead, while `agy` loads its own workspace/customization context.
- Images in Pi messages are not forwarded yet.
- Antigravity exposes thinking-token counts but not private reasoning text, so Pi receives usage rather than a hidden-thinking transcript.
- The first turn of a persistent worker still pays Antigravity CLI startup/harness cost. The main latency gain is on compatible follow-up turns.

## Requirements

- Current Pi with native `Provider` extension support
- Node.js 22+
- Official Google Antigravity CLI `agy >= 1.1.15`
- An account authenticated through the official `agy` client

Install Antigravity CLI using Google's normal installer, then launch `agy` once and complete its login flow. Verify:

```bash
agy --version
agy --output-format json models
```

## Install this package locally

Unpack the project, then install that directory as a Pi package:

```bash
pi install /absolute/path/to/pi-agy-native-0.2.0
```

Restart Pi (or reload extensions if appropriate), then open:

```text
/agy-native
/model
```

No Google credential is requested or stored by this extension. Authentication remains owned by `agy` and the operating-system keyring.

## Models and effort

The extension immediately registers a fallback catalog, then refreshes it from:

```bash
agy --output-format json models
```

Effort-suffixed upstream IDs are grouped into one Pi model. For example:

```text
gemini-3.7-flash-low
gemini-3.7-flash-medium
gemini-3.7-flash-high
        ↓
antigravity/gemini-3.7-flash
```

Pi thinking levels are mapped only to effort levels actually advertised by `agy`:

```text
minimal / low  → low when available
medium         → medium, otherwise nearest supported level
high/xhigh/max → high when available, otherwise strongest supported level
```

`off` is marked unsupported for effort-driven models. If the caller supplies no reasoning value, the provider selects the strongest advertised effort.

## Transport model

### Default: `auto`

`PI_AGY_TRANSPORT=auto` is the default.

For a new compatible Pi turn the provider tries the persistent stream-json driver first. If the installed `agy` rejects all supported inbound stream envelopes **before it has emitted any turn event**, the request is known not to have entered the agent loop, so the provider safely retries through the proven one-shot `agy -p <prompt>` path.

Once Antigravity has emitted a `step_update` or `result`, the provider will **never** automatically retry that request through another transport. A coding turn may already have edited files or executed commands, and automatically repeating it could execute side effects twice.

### Persistent worker lifecycle

A worker is reusable only when all relevant state matches:

```text
Pi session + workspace + model + effort + mode + sandbox/permission settings + input protocol
```

A compatible next turn writes one NDJSON user message to the same process. The prompt does not need to appear in process argv on this path.

The worker is discarded when:

- Pi history branches, compacts, or no longer matches the stored prefix
- model or effort changes
- workspace or runtime configuration changes
- the request is aborted or times out
- Antigravity reports a failed turn
- the child process crashes/exits
- the worker stays idle longer than `PI_AGY_IDLE_TIMEOUT_MS`
- `/agy-native reset` is executed

This favors correctness over retaining a possibly divergent agent process.

### One-shot fallback

The compatibility path uses the already live-tested form:

```text
agy [flags] -p <prompt>
```

with `shell: false`, `--output-format stream-json`, and `--conversation <id>` for continuation. Because official one-shot print mode takes the prompt as the value of `-p`, the prompt is visible to local process-argument inspection and is subject to OS argv length limits on this fallback path. Persistent mode avoids those two drawbacks by sending turns over stdin NDJSON.

You can force a transport for diagnostics:

```bash
PI_AGY_TRANSPORT=persistent pi   # fail instead of falling back
PI_AGY_TRANSPORT=oneshot pi      # disable persistent workers
```

## Provider commands

```text
/agy-native
```

Shows detected `agy` version, model count, active persistent-worker count, configured transport mode, and executable path.

A healthy persistent session should normally go from `0 worker(s)` before the first request to `1 worker(s)` after a successful turn.

```text
/agy-native refresh
```

Re-runs machine-readable model discovery and refreshes Pi's provider snapshot.

```text
/agy-native reset
```

Closes every live Antigravity worker, clears transport capability/schema caches, and drops Pi ↔ Antigravity conversation bindings. The next request starts cleanly.

## Context synchronization

This integration deliberately does not pretend Antigravity is a stateless chat-completions endpoint.

For a fresh Pi session containing only the current user turn, the exact user text is sent to Antigravity without a wrapper prompt. For an existing Pi history that must be seeded or re-seeded, the provider builds a compact host-conversation snapshot.

After a successful turn it stores a semantic fingerprint of the Pi prefix plus the resulting assistant response. On the next request:

- matching prefix → reuse the same persistent worker and send only newly-added host messages
- mismatching/shorter/rewritten prefix → close the worker and seed a fresh Antigravity conversation

This is what protects compaction, branch navigation, edited history, and model switching from silently continuing the wrong Antigravity state.

## Security defaults

Default runtime behavior:

```text
mode:              accept-edits
sandbox:           enabled
skip permissions:  enabled
transport:         auto
idle worker:       10 minutes
```

agy print mode cannot show a permission prompt, and `--mode accept-edits` is ignored headless, so writes/commands would otherwise be auto-denied. The default therefore passes `--dangerously-skip-permissions`. `--sandbox` still restricts the terminal. Opt out with:

```bash
PI_AGY_SKIP_PERMISSIONS=0
```

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `AGY_BIN` | auto-detect | Exact path to official `agy` executable |
| `PI_AGY_WORKSPACE` | current process cwd | Workspace passed as child cwd and `--add-dir` |
| `PI_AGY_MODE` | `accept-edits` | `default`, `accept-edits`, or `plan` |
| `PI_AGY_SANDBOX` | `1` | Enable/disable official `--sandbox` |
| `PI_AGY_SKIP_PERMISSIONS` | `1` | Pass `--dangerously-skip-permissions` (required for writes in print mode). Set `0` to disable |
| `PI_AGY_PRINT_TIMEOUT` | `30m` | Official Antigravity print timeout |
| `PI_AGY_HARD_TIMEOUT_MS` | `2100000` | Independent outer per-turn timeout (35 min) |
| `PI_AGY_IDLE_TIMEOUT_MS` | `600000` | Close an idle persistent worker after 10 min |
| `PI_AGY_TRANSPORT` | `auto` | `auto`, `persistent`, or `oneshot` |

## Performance expectations

The first request of a new worker still initializes the Antigravity agent harness, auth state, tools/customizations, workspace, and model context. It can therefore resemble a normal `agy -p` cold start.

The expected improvement is on the second and later compatible turns:

```text
0.1.x
turn 1 → spawn agy → initialize → run → exit
turn 2 → spawn agy → initialize → resume → run → exit
turn 3 → spawn agy → initialize → resume → run → exit

0.2.0 persistent
turn 1 → spawn agy → initialize → run ─┐
turn 2 → send NDJSON → run            │ same process/session
turn 3 → send NDJSON → run            │
                                      └─ idle/invalidated → exit
```

Model effort still matters: Gemini 3.7 Flash `high` can spend materially more reasoning time than `low` or `medium`, even after CLI cold-start overhead has been removed.

## Why no OAuth integration?

This package intentionally rejects the common pattern:

```text
Pi extension → extract/reuse Antigravity OAuth token → call private Google endpoint
```

It uses:

```text
Pi extension → official agy subprocess → Google
```

The extension does not need to know how Google stores, refreshes, fingerprints, or transports the account credential. This reduces credential/protocol risk, but is not a legal or Terms-of-Service guarantee; users should evaluate Google's current terms for their use case.

## Development and tests

The source is TypeScript and has no runtime npm dependencies.

```bash
npm test
```

The suite covers, among other paths:

- model discovery, Gemini 3.7 fallback, effort grouping/mapping
- one-shot command construction and real fake-process integration
- persistent input/output argument construction
- UTF-8/CJK/emoji-safe NDJSON streaming
- multi-turn reuse of the same persistent PID
- input-envelope negotiation
- branch/history divergence worker replacement
- model/effort change worker replacement
- idle worker cleanup
- abort/process-tree cleanup
- safe auto fallback only before an agent turn begins
- strict no-retry behavior once a turn has emitted agent events
- result-error propagation and malformed NDJSON recovery

The persistent protocol is intentionally isolated behind `AgyTransportManager`; the known-good one-shot runner remains independent so upstream Antigravity changes cannot silently destroy the fallback path.
