# Execution Backend Contract: Terminal-First SDD Coordinator Execution V2

`ExecutionBackend` isolates V2 orchestration from Hermes/mock task execution.

## Interface

```ts
type ExecutionBackendId = 'mock' | 'hermes';

type BackendTaskRole = 'PARENT' | 'WORKER' | 'REVIEW' | 'HUMAN_INPUT' | 'CONTINUATION';

type BackendTaskState =
  | 'PENDING'
  | 'QUEUED'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'BLOCKED'
  | 'CANCELED'
  | 'TIMED_OUT';

type CreateParentTaskInput = {
  runId: string;
  title: string;
  body: string;
  provider: string;
  metadata: Record<string, unknown>;
};

type CreateWorkerTaskInput = {
  runId: string;
  workerTaskId: string;
  parentBackendTaskId: string;
  title: string;
  body: string;
  assignee?: string;
  provider: string;
  dependsOnBackendTaskIds: string[];
  idempotencyKey: string;
  metadata: Record<string, unknown>;
};

type BackendTaskSnapshot = {
  backend: ExecutionBackendId;
  backendTaskId: string;
  role: BackendTaskRole;
  state: BackendTaskState;
  summary?: string;
  result?: unknown;
  blockedReason?: string;
  failureReason?: string;
  assignee?: string;
  parentBackendTaskId?: string;
  logRef?: string;
  updatedAt: string;
};
```

Required operations:

```ts
interface ExecutionBackend {
  id: ExecutionBackendId;
  health(): Promise<{ available: boolean; message?: string }>;
  createParentTask(input: CreateParentTaskInput): Promise<BackendTaskSnapshot>;
  createWorkerTasks(inputs: CreateWorkerTaskInput[]): Promise<BackendTaskSnapshot[]>;
  createHumanInputTask(input: CreateHumanInputTaskInput): Promise<BackendTaskSnapshot>;
  createContinuationTask(input: CreateContinuationTaskInput): Promise<BackendTaskSnapshot>;
  syncTask(backendTaskId: string): Promise<BackendTaskSnapshot>;
  syncRun(runId: string, backendTaskIds: string[]): Promise<BackendTaskSnapshot[]>;
  logs(backendTaskId: string, tail?: number): Promise<BackendLogEntry[]>;
  cancel(backendTaskId: string, reason?: string): Promise<{ success: boolean; message: string }>;
}
```

## Mock Backend Behavior

- Always available in tests unless configured to simulate unavailability.
- Creates deterministic backend task ids.
- Supports fixtures for success, partial failure, conflict, human gate, timeout, and cancellation.
- Can mark multiple independent tasks `QUEUED` or `RUNNING` concurrently to prove parallelism.
- Does not call real providers unless a test explicitly injects a provider adapter.

## Hermes Backend Behavior

- Creates one parent task per `CoordinatorRunV2`.
- Creates one Hermes worker task per `WorkerTaskV2`.
- Persists task id mappings immediately after successful creation.
- Syncs status, summary, result, blocked reason, failure reason, and log references into local V2 state.
- Treats missing CLI/gateway/board/task responses as `BLOCKED` or `FAILED`.
- Supports best-effort cancellation for unfinished tasks.
- Supports human input and continuation using Hermes-style human-input and continuation tasks.

## Status Mapping

| Hermes-style status | V2 backend state |
| --- | --- |
| `pending_dispatch`, `todo`, `triage`, `ready` | `QUEUED` |
| `running` | `RUNNING` |
| `done` | `COMPLETED` |
| `blocked` | `BLOCKED` |
| `failed`, `crashed`, `gave_up` | `FAILED` |
| `timed_out` | `TIMED_OUT` |
| `canceled`, `archived_by_cancel` | `CANCELED` |

## Failure Rules

- Backend unavailable during parent creation: run enters `BLOCKED` or `FAILED`; no silent success.
- Partial worker creation failure: created mappings are retained; missing tasks are marked failed/blocked and the run becomes `PARTIAL` or `BLOCKED` depending on review state.
- Sync mismatch: persist the mismatch as a warning log and keep the last known local state until a deterministic transition can be made.
- Cancellation failure: record the failed cancellation attempt and mark local task state based on backend state after sync.
