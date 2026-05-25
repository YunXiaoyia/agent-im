# CLI Contract: Terminal-First SDD Coordinator Execution V2

CLI commands are thin wrappers over the V2 API/service layer. Output defaults to readable terminal text and supports a JSON mode for tests and automation.

## Common Rules

- Every command that reads a run may first request a backend sync unless `--no-sync` is provided.
- Errors must include `code`, `message`, and optional `runId`/`taskId`/`gateId`.
- Errors must never include API keys, authorization headers, raw tokens, or full provider secrets.
- `--json` returns the DTO shapes defined in shared V2 types.
- Unknown ids return a not-found error and non-zero exit.

## `pnpm v2:run`

```bash
pnpm v2:run --question "..." [--providers qwen,deepseek] [--backend mock|hermes] [--allow-fallback] [--json]
```

### Input

- `question`: required non-empty requirement text.
- `providers`: optional ordered provider list; default is `mock`.
- `backend`: optional execution backend; default is `mock` for automated/local tests.
- `allow-fallback`: optional explicit fallback permission; default false.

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

## `pnpm v2:logs`

```bash
pnpm v2:logs <runId> [--tail 100] [--level info|warn|error|debug] [--json]
```

### Output Fields

- `runId`
- `entries[]`: each entry includes `timestamp`, `stage`, `level`, `event`, `taskId`, `gateId`, `backendTaskId`, `provider`, `message`, `errorCode`, `metadata`.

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

## `pnpm v2:providers`

```bash
pnpm v2:providers [--json]
```

### Output Fields

- `providers[]`: provider id, default model list, runtime kind, health availability if known, fallback capability.

## `pnpm v2:provider-health`

```bash
pnpm v2:provider-health qwen [--model qwen-plus] [--json]
pnpm v2:provider-health deepseek [--model deepseek-chat] [--json]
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
