# Quickstart: Terminal-First SDD Coordinator Execution V2

This quickstart defines expected validation flows for implementation.

## Setup

```bash
pnpm install
pnpm --filter @agent-im/shared build
pnpm --filter api prisma:generate
pnpm --filter api prisma:migrate
```

The default automated path uses mock provider and mock execution backend.

`pnpm v2:run` enters an interactive terminal session by default. Use `--no-interactive` in scripts or tests that need one-shot behavior.

Hermes remains optional for this feature slice. Use the mock backend for automated validation unless `HERMES_BACKEND_URL` or `HERMES_CLI` is configured for a real backend.

## Mock Run Happy Path

```bash
pnpm v2:run --question "Create a small SDD plan for a mock feature" --backend mock --providers mock
> Add one more constraint and continue the same run
> /exit
pnpm v2:status <runId>
pnpm v2:logs <runId>
pnpm v2:report <runId>
```

Expected:

- Run id is printed.
- Stage and state are visible.
- Spec, plan, tasks, and final report documents are discoverable.
- Worker tasks include local ids and backend task ids.
- Provider usage shows `mock`.
- Interactive input is persisted in the same run conversation history.
- Final report is synthesized by Coordinator.

Representative non-secret JSON fields:

```json
{
  "id": "<runId>",
  "stage": "COMPLETED",
  "state": "COMPLETED",
  "executionBackend": "mock",
  "primaryProvider": "mock",
  "fallbackState": "NONE",
  "documents": [{ "type": "SPEC", "contentPath": "specs/..." }],
  "workerTasks": [{ "state": "COMPLETED", "backendTaskId": "mock-task-..." }]
}
```

## Continue Existing Run

```bash
pnpm v2:continue <runId> --text "Add acceptance criteria for the previous plan"
pnpm v2:status <runId>
```

Expected:

- No duplicate run is created.
- The new user input is persisted as a run message.
- The Coordinator resumes immediately or queues the input for the next safe checkpoint.
- If the run was already completed, a continuation round is created while the previous final report remains available.

## Mock Parallel Worker Path

```bash
pnpm v2:run --question "Plan three independent mock tasks and validate them" --backend mock --providers mock
> /exit
pnpm v2:status <runId> --json
```

Expected:

- At least three Worker tasks exist.
- At least two independent Worker tasks show queued/running overlap before review.
- Validation task uses a different worker identity than implementation task unless an override reason is recorded.

## Mock Partial Failure Path

Use the implementation's mock fixture flag or seeded test scenario for one successful Worker and one failing Worker.

```bash
pnpm v2:run --question "Mock partial failure scenario" --backend mock --providers mock
> /exit
pnpm v2:status <runId>
pnpm v2:report <runId>
```

Expected:

- Run enters `PARTIAL`.
- Successful Worker result is retained.
- Failed Worker reason is visible.
- Report identifies partial status and residual risk.

## Mock Human Gate Continuation

Use the implementation's mock fixture flag or seeded test scenario for missing information.

```bash
pnpm v2:run --question "Mock missing information gate" --backend mock --providers mock
> /exit
pnpm v2:status <runId>
pnpm v2:answer <runId> <gateId> --text "Use option A and continue"
pnpm v2:status <runId>
```

Expected:

- Open gate is visible with question/context.
- Answer is persisted.
- Run continues without duplicating completed Worker tasks.

## Mock Cancellation

```bash
pnpm v2:run --question "Mock long running task" --backend mock --providers mock
> /exit
pnpm v2:cancel <runId> --reason "operator requested stop"
pnpm v2:status <runId>
pnpm v2:report <runId>
```

Expected:

- Run enters `CANCELED`.
- Unfinished Worker tasks are `CANCELED` or terminally stopped.
- Completed outputs remain visible.

## Provider Health Manual Acceptance

Qwen:

```bash
export DASHSCOPE_API_KEY=...
pnpm v2:provider-health qwen --model qwen-plus
```

DeepSeek:

```bash
export DEEPSEEK_API_KEY=...
pnpm v2:provider-health deepseek --model deepseek-v4-flash
```

Expected:

- Valid keys report provider availability and capabilities.
- Missing keys report a provider-scoped unavailable reason.
- No secret value appears in stdout, stderr, API response, or persisted logs.

Record manual evidence without secrets:

- Provider id and model.
- Command timestamp.
- `available` boolean.
- Adapter id.
- Capability model list.
- Redacted unavailable reason or redacted error, if unavailable.
- A short invoke result summary when a real Worker invoke is manually exercised.

Manual evidence template:

| Provider | Model | Timestamp | Health | Adapter | Invoke summary | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| qwen | qwen-plus | 2026-05-25T21:36Z | available=true | qwen-openai-compatible | `invokeWorkerV2` actualProvider=qwen, fallbackUsed=false, non-empty text response; V2 mock run completed with provider=qwen | Local env used mixed-case `Qwen_API_KEY`; exported `QWEN_API_KEY`/`DASHSCOPE_API_KEY` aliases in-process only. |
| deepseek | deepseek-v4-flash | 2026-05-25T21:36Z | available=true | deepseek-openai-compatible | `invokeWorkerV2` actualProvider=deepseek, fallbackUsed=false, non-empty text response; V2 mock run completed with provider=deepseek | Used `DEEPSEEK_API_KEY` from local env. |

Caveats:

- Manual provider checks must not paste secrets into terminal prompts, V2 questions, gate answers, logs, or this document.
- If the local `.env` uses a provider-specific alias, export the adapter-supported variable name in the shell before running the CLI.
- A missing or invalid key is an acceptable negative manual check only when the unavailable reason is provider-scoped and redacted.

## Explicit Fallback Manual Check

Without fallback:

```bash
pnpm v2:run --question "Provider failure check" --providers qwen,deepseek --backend mock
```

Expected:

- If Qwen is unavailable, the run blocks or fails without silently switching.

With fallback:

```bash
pnpm v2:run --question "Provider fallback check" --providers qwen,deepseek --backend mock --allow-fallback
pnpm v2:status <runId>
pnpm v2:logs <runId>
```

Expected:

- Any fallback event lists original provider, fallback provider, reason, task id, and time.

## Regression Gates

Run before completion:

```bash
pnpm --filter @agent-im/shared typecheck
pnpm --filter api typecheck
pnpm --filter api test
pnpm --filter web test
pnpm typecheck
```

Existing flows that must remain green:

- IM message send.
- @Agent mention dispatch.
- A2A handoff depth behavior.
- Legacy `CollaborationRun` creation, status, cancellation, workroom, and workspace tests.
- Provider runtime tests for mock and OpenAI-compatible adapters.
- Security tests covering secret redaction and protected operations.

Recorded automated regression coverage:

- `pnpm --filter api test coordinator-v2-regression.test.ts`
- `pnpm --filter api test mention.test.ts a2a.test.ts collaboration.test.ts provider-runtime.test.ts websocket.test.ts`
