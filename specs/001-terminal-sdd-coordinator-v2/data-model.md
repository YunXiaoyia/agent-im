# Data Model: Terminal-First SDD Coordinator Execution V2

## CoordinatorRunV2

Represents one terminal-created SDD multi-agent execution run.

### Fields

- `id`: stable run id.
- `createdById`: optional existing user/operator id when authenticated.
- `question`: original user requirement.
- `stage`: current coordinator stage.
- `state`: terminal lifecycle state.
- `providerListJson`: requested providers in order.
- `primaryProvider`: selected provider for Coordinator work.
- `fallbackAllowed`: boolean policy for this run.
- `fallbackState`: `NONE`, `AVAILABLE`, `USED`, `DISALLOWED`, or `FAILED`.
- `interactiveDefault`: whether `v2:run` keeps the terminal attached by default for this run.
- `currentRound`: continuation/review round number.
- `executionBackend`: backend id, initially `mock` or `hermes`.
- `backendParentTaskId`: Hermes/mock parent task id when created.
- `sddDocumentRoot`: stable path or logical root for generated documents.
- `finalReportDocumentId`: nullable reference to final report document.
- `errorCode`: nullable stable error code.
- `errorMessage`: nullable redacted operator message.
- `blockedReason`: nullable blocked reason.
- `conflictSummary`: nullable current conflict summary.
- `canceledById`: nullable user/operator id.
- `timeoutMs`: nullable run timeout.
- `startedAt`, `finishedAt`, `canceledAt`, `createdAt`, `updatedAt`.

### Stage Values

- `DRAFTING_SPEC`
- `PLANNING`
- `DISPATCHING`
- `RUNNING`
- `REVIEWING`

### State Values

- `DRAFTING_SPEC`
- `PLANNING`
- `DISPATCHING`
- `RUNNING`
- `REVIEWING`
- `COMPLETED`
- `PARTIAL`
- `BLOCKED`
- `CONFLICTED`
- `CANCELED`
- `TIMED_OUT`
- `FAILED`

### Relationships

- Has many `SddDocument`.
- Has many `WorkerTaskV2`.
- Has many `HumanGateV2`.
- Has many `RunLogV2`.
- Has many `RunMessageV2`.
- Has many `HermesBackendTaskMapping`.

### Validation Rules

- `question` must be non-empty.
- Fallback may only be recorded as `USED` when `fallbackAllowed=true`.
- Terminal states cannot transition back to active states except through an explicit continuation path from `BLOCKED` or `CONFLICTED`.
- `COMPLETED` requires a final report document.
- Continuing a completed run increments `currentRound` and preserves previous final report documents.
- `PARTIAL` requires at least one completed Worker task and at least one failed/blocked/timed-out Worker task.

## RunMessageV2

Represents one user, Coordinator, or system conversation entry within a long-running V2 run.

### Fields

- `id`
- `runId`
- `role`: `USER`, `COORDINATOR`, `SYSTEM`
- `source`: `RUN_INTERACTIVE`, `RUN_INITIAL_QUESTION`, `CONTINUE_COMMAND`, `HUMAN_GATE_ANSWER`, `COORDINATOR_SUMMARY`
- `content`
- `round`
- `metadataJson`: optional redacted metadata such as terminal session id or linked gate id.
- `createdAt`

### Relationships

- Belongs to `CoordinatorRunV2`.

### Validation Rules

- User messages must be non-empty.
- Messages for canceled, timed-out, or failed runs are rejected unless a future reopen mode is explicitly added.
- Messages for completed runs create a new continuation round rather than overwriting prior final reports.

## SddDocument

Represents a generated or updated SDD artifact.

### Fields

- `id`
- `runId`
- `type`: `SPEC`, `PLAN`, `TASKS`, `FINAL_REPORT`
- `status`: `DRAFT`, `GENERATED`, `VALIDATED`, `FAILED`, `SUPERSEDED`
- `version`: monotonically increasing per run and type.
- `title`
- `summary`
- `content`: persisted document body or serialized content.
- `contentPath`: nullable stable file path.
- `artifactId`: nullable existing artifact reference.
- `provenanceJson`: provider/coordinator/source metadata.
- `validationJson`: checklist or validation result metadata.
- `createdAt`, `updatedAt`.

### Relationships

- Belongs to `CoordinatorRunV2`.

### Validation Rules

- `(runId, type, version)` must be unique.
- `FINAL_REPORT` can only become `VALIDATED` after review.
- `content` or `contentPath` must be present.

## WorkerTaskV2

Represents a Coordinator-created Worker task.

### Fields

- `id`
- `runId`
- `sequence`: stable display order.
- `title`
- `brief`: task prompt/brief.
- `role`: logical worker role such as `research`, `implementation`, `validation`, `review`, or `custom`.
- `assignee`: logical worker/profile id.
- `provider`: requested provider.
- `actualProvider`: provider used after allowed fallback.
- `fallbackUsed`: boolean.
- `fallbackReason`: nullable redacted reason.
- `state`
- `priority`: `HIGH`, `NORMAL`, `LOW`.
- `dependsOnJson`: list of WorkerTaskV2 ids or planned dependency keys.
- `backendTaskId`: nullable Hermes/mock task id.
- `backendStatus`: last backend status snapshot.
- `backendSummary`: last backend summary.
- `resultSummary`
- `resultJson`: structured result and artifact references.
- `blockedReason`
- `failureReason`
- `errorCode`
- `startedAt`, `finishedAt`, `createdAt`, `updatedAt`.

### State Values

- `PENDING`
- `QUEUED`
- `RUNNING`
- `COMPLETED`
- `FAILED`
- `BLOCKED`
- `CANCELED`
- `TIMED_OUT`

### Relationships

- Belongs to `CoordinatorRunV2`.
- Has one or more `HermesBackendTaskMapping` rows depending on backend task roles.
- Can be referenced by `HumanGateV2` for task-specific gates.

### Validation Rules

- Worker tasks cannot create child Worker tasks.
- Independent tasks may be queued concurrently.
- A validation task should not use the same assignee as the implementation task it validates unless an override reason is recorded in `resultJson` or run logs.
- Terminal state requires `finishedAt`.

## HumanGateV2

Represents a human decision required to continue, cancel, or resolve a run.

### Fields

- `id`
- `runId`
- `workerTaskId`: nullable task-specific gate.
- `type`: `MISSING_INFO`, `PERMISSION`, `BUDGET`, `CONFLICT`, `HIGH_RISK`, `BACKEND_UNAVAILABLE`, `PROVIDER_UNAVAILABLE`, `OTHER`
- `status`: `OPEN`, `ANSWERED`, `CANCELED`, `EXPIRED`
- `question`
- `context`
- `optionsJson`: optional choices.
- `riskLevel`: `LOW`, `MEDIUM`, `HIGH`
- `answerText`
- `answeredById`
- `answeredAt`
- `continuationJson`: stage/task continuation metadata.
- `createdAt`, `updatedAt`.

### Relationships

- Belongs to `CoordinatorRunV2`.
- Optionally belongs to `WorkerTaskV2`.

### Validation Rules

- Open gates block continuation of the affected run or task.
- An answered gate cannot be answered again.
- Gates for canceled/timed-out runs cannot continue the run.
- High-risk or destructive actions require a gate before execution.

## HermesBackendTaskMapping

Maps local V2 entities to Hermes-style backend task ids.

### Fields

- `id`
- `runId`
- `workerTaskId`: nullable.
- `humanGateId`: nullable.
- `backend`: `mock` or `hermes`.
- `backendTaskId`
- `role`: `PARENT`, `WORKER`, `REVIEW`, `HUMAN_INPUT`, `CONTINUATION`
- `status`
- `assignee`
- `parentBackendTaskId`
- `metadataJson`
- `lastSyncedAt`
- `createdAt`, `updatedAt`.

### Validation Rules

- `(backend, backendTaskId)` must be unique.
- A `WORKER` mapping must reference a `WorkerTaskV2`.
- A `HUMAN_INPUT` mapping should reference a `HumanGateV2`.

## RunLogV2

Structured operator-visible run log.

### Fields

- `id`
- `runId`
- `workerTaskId`: nullable.
- `humanGateId`: nullable.
- `backendTaskId`: nullable.
- `stage`
- `level`: `DEBUG`, `INFO`, `WARN`, `ERROR`
- `event`: stable event name.
- `provider`: nullable.
- `message`: redacted human-readable message.
- `errorCode`: nullable.
- `metadataJson`: redacted structured metadata.
- `createdAt`.

### Validation Rules

- Secrets, authorization headers, API keys, and raw provider tokens must not be stored.
- Provider fallback, backend sync failures, gate creation, gate answer, cancellation attempts, and terminal state transitions must produce log entries.

## ProviderRuntimeSelection

Provider selection is stored inline on `CoordinatorRunV2` and `WorkerTaskV2`, with capability snapshots in log metadata where needed.

### Values

- `requestedProvider`
- `actualProvider`
- `model`
- `fallbackAllowed`
- `fallbackUsed`
- `fallbackReason`
- `healthState`
- `capabilities`

### Validation Rules

- Real providers require health checks to return non-secret errors when unavailable.
- Qwen uses `DASHSCOPE_API_KEY`.
- DeepSeek uses `DEEPSEEK_API_KEY`.
- Automated tests use mock provider by default.

## State Transition Summary

### CoordinatorRunV2

```text
DRAFTING_SPEC
  -> PLANNING
  -> DISPATCHING
  -> RUNNING
  -> REVIEWING
  -> COMPLETED
```

Any active state may transition to:

```text
BLOCKED
CONFLICTED
CANCELED
TIMED_OUT
FAILED
```

Review may transition to:

```text
PARTIAL
COMPLETED
BLOCKED
CONFLICTED
FAILED
```

Answered human gates may continue:

```text
BLOCKED -> DISPATCHING | RUNNING | REVIEWING
CONFLICTED -> REVIEWING | DISPATCHING
```

### WorkerTaskV2

```text
PENDING -> QUEUED -> RUNNING -> COMPLETED
```

Any non-terminal Worker state may transition to:

```text
FAILED
BLOCKED
CANCELED
TIMED_OUT
```
