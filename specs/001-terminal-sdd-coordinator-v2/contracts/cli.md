# CLI Contract: Terminal-First SDD Coordinator Execution V2

CLI commands are thin wrappers over the V2 API/service layer. Output defaults to readable terminal text and supports a JSON mode for tests and automation.

## Common Rules

- Every command that reads a run may first request a backend sync unless `--no-sync` is provided.
- Errors must include `code`, `message`, and optional `runId`/`taskId`/`gateId`.
- Errors must never include API keys, authorization headers, raw tokens, or full provider secrets.
- `--json` returns the DTO shapes defined in shared V2 types.
- Unknown ids return a not-found error and non-zero exit.
- `pnpm v2:run` enters interactive mode by default. Use `--no-interactive` for one-shot automation.
- Interactive mode appends each user input to the same run and uses the same continuation path as `pnpm v2:continue <runId> --text "..."`.

## `pnpm v2:run`

```bash
pnpm v2:run --question "..." [--providers qwen,deepseek] [--backend mock|hermes] [--allow-fallback] [--no-interactive] [--json]
```

### Input

- `question`: required non-empty requirement text.
- `providers`: optional ordered provider list; default is `mock`.
- `backend`: optional execution backend; default is `mock` for automated/local tests.
- `allow-fallback`: optional explicit fallback permission; default false.
- `no-interactive`: optional automation mode; default is interactive terminal mode.

### Output Fields

- `runId`
- `stage`
- `state`
- `sddDocuments[]`
- `workerTasks[]`
- `backend.parentTaskId`
- `providers.requested`
- `providers.actual`
- `fallback`
- `logsTail[]`
- `interactive`: whether the CLI remains attached to the run session.

## `pnpm v2:continue`

```bash
pnpm v2:continue <runId> --text "..." [--interactive] [--json]
```

### Input

- `runId`: required existing run id.
- `text`: required additional user instruction or context.
- `interactive`: optional; after appending the text, remain attached to the run session for more input.

### Output Fields

- `runId`
- `messageId`
- `stage`
- `state`
- `continuationQueued`
- `nextAction`
- `logsTail[]`

### Behavior

- Appends input to the same run conversation history.
- Does not create a duplicate `CoordinatorRunV2`.
- If the run is active, queues the input for the Coordinator's next safe checkpoint.
- If the run is `BLOCKED` or `CONFLICTED`, attempts to resume through the same continuation path used by human-gate answers.
- If the run is `COMPLETED`, creates a new continuation round and preserves the previous final report as historical output.
- If the run is `CANCELED`, `TIMED_OUT`, or `FAILED`, returns a terminal-state error unless an explicit future reopen mode is added.

## `pnpm v2:status`

```bash
pnpm v2:status <runId> [--json] [--no-sync]
```

### Output Fields

- `runId`
- `stage`
- `state`
- `sddDocumentRoot`
- `sddDocuments[]`
- `workerTasks[]`
- `humanGates[]`
- `providerUsage`
- `fallbackEvents`
- `backendMappings[]`
- `errors[]`
- `blockedReason`
- `conflictSummary`
- `finalReport`

### Status Checklist

`--json` output must expose the raw run DTO so automation can read:

- Run identity and lifecycle: `id`, `stage`, `state`, `createdAt`, `updatedAt`, `startedAt`, `finishedAt`, `canceledAt`.
- SDD artifacts: `sddDocumentRoot`, `documents[].type`, `documents[].contentPath`, `finalReportDocumentId`.
- Worker state: `workerTasks[].id`, `workerTasks[].role`, `workerTasks[].state`, `workerTasks[].backendTaskId`, timeout and failure fields.
- Backend traceability: `executionBackend`, `backendParentTaskId`, `backendMappings[]`.
- Provider traceability: `providerList`, `primaryProvider`, `fallbackAllowed`, `fallbackState`.
- Human intervention: `humanGates[].id`, `humanGates[].type`, `humanGates[].status`, `blockedReason`, `conflictSummary`.
- Errors: `errorCode` and redacted `errorMessage`.

## `pnpm v2:logs`

```bash
pnpm v2:logs <runId> [--tail 100] [--level info|warn|error|debug] [--json]
```

### Output Fields

- `runId`
- `entries[]`: each entry includes `timestamp`, `stage`, `level`, `event`, `taskId`, `gateId`, `backendTaskId`, `provider`, `message`, `errorCode`, `metadata`.

### Logs Checklist

Log entries must be stable for terminal review and automation:

- `runId` is present at the envelope level.
- `entries[]` in the CLI contract maps to API `logs[]`.
- Each log includes `id`, `createdAt`, `stage`, `level`, `event`, `message`, and optional `workerTaskId`, `humanGateId`, `backendTaskId`, `provider`, `errorCode`, `metadata`.
- Entries are ordered oldest-to-newest after tail filtering.
- `message` and `metadata` are redacted before persistence and before CLI rendering.

## `pnpm v2:answer`

```bash
pnpm v2:answer <runId> <gateId> --text "..." [--json]
```

### Input

- `runId`: required.
- `gateId`: required open gate id.
- `text`: required answer or decision.

### Output Fields

- `runId`
- `gateId`
- `gateStatus`
- `nextStage`
- `state`
- `continuationQueued`

## `pnpm v2:cancel`

```bash
pnpm v2:cancel <runId> [--reason "..."] [--json]
```

### Output Fields

- `runId`
- `state`
- `canceledTasks[]`
- `backendCancellationAttempts[]`
- `partialReportAvailable`

## `pnpm v2:report`

```bash
pnpm v2:report <runId> [--json]
```

### Output Fields

- `runId`
- `state`
- `finalReport`
- `sddDocuments[]`
- `artifacts[]`
- `workerSummaries[]`
- `failures[]`
- `humanGateDecisions[]`
- `providerUsage`
- `fallbackEvents`
- `residualRisks[]`

### Report Checklist

Report output must be usable even for partial or canceled runs:

- `runId`, `state`, and `finalReport` are always included.
- `sddDocuments[]` and `artifacts[]` preserve document and generated file paths.
- `workerSummaries[]` includes worker task id, role, state, provider, and failure/blocking reason when present.
- `failures[]`, `humanGateDecisions[]`, and `residualRisks[]` distinguish incomplete work from successful output.
- `providerUsage` and `fallbackEvents` show requested/actual provider changes without exposing secrets.

## `pnpm v2:providers`

```bash
pnpm v2:providers [--json]
```

### Output Fields

- `providers[]`: provider id, default model list, runtime kind, health availability if known, fallback capability.

## `pnpm v2:provider-health`

```bash
pnpm v2:provider-health qwen [--model qwen-plus] [--json]
pnpm v2:provider-health deepseek [--model deepseek-v4-flash] [--json]
```

### Output Fields

- `provider`
- `model`
- `available`
- `adapterId`
- `capabilities`
- `latencyClass` if measured
- `unavailableReason`
- `redactedError`

## Exit Codes

- `0`: success.
- `1`: validation error or not found.
- `2`: run is blocked, conflicted, failed, or canceled as a command outcome.
- `3`: provider/backend unavailable.
- `4`: authentication or authorization failure.
