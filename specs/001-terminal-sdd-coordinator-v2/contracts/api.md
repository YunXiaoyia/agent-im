# API Contract: Terminal-First SDD Coordinator Execution V2

The CLI uses these API/service contracts. Routes require existing authentication when served through Fastify. Trusted local CLI mode may use existing development authentication patterns but must still pass actor context to services.

## DTOs

### CoordinatorRunV2DTO

```ts
type CoordinatorRunV2DTO = {
  id: string;
  question: string;
  stage: CoordinatorRunV2Stage;
  state: CoordinatorRunV2State;
  providerList: string[];
  primaryProvider: string;
  fallbackAllowed: boolean;
  fallbackState: V2FallbackState;
  executionBackend: string;
  backendParentTaskId: string | null;
  interactiveDefault: boolean;
  sddDocumentRoot: string | null;
  finalReportDocumentId: string | null;
  blockedReason: string | null;
  conflictSummary: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  canceledAt: string | null;
  documents: SddDocumentDTO[];
  workerTasks: WorkerTaskV2DTO[];
  humanGates: HumanGateV2DTO[];
  messages: RunMessageV2DTO[];
  backendMappings: BackendTaskMappingDTO[];
};
```

### CreateCoordinatorRunV2Request

```ts
type CreateCoordinatorRunV2Request = {
  question: string;
  providers?: string[];
  backend?: 'mock' | 'hermes';
  allowFallback?: boolean;
  interactive?: boolean;
  idempotencyKey?: string;
  timeoutMs?: number;
};
```

### ContinueCoordinatorRunV2Request

```ts
type ContinueCoordinatorRunV2Request = {
  text: string;
  interactive?: boolean;
};
```

### RunMessageV2DTO

```ts
type RunMessageV2DTO = {
  id: string;
  runId: string;
  role: 'USER' | 'COORDINATOR' | 'SYSTEM';
  source: 'RUN_INITIAL_QUESTION' | 'RUN_INTERACTIVE' | 'CONTINUE_COMMAND' | 'HUMAN_GATE_ANSWER' | 'COORDINATOR_SUMMARY';
  content: string;
  round: number;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};
```

### AnswerHumanGateV2Request

```ts
type AnswerHumanGateV2Request = {
  text: string;
};
```

### CancelCoordinatorRunV2Request

```ts
type CancelCoordinatorRunV2Request = {
  reason?: string;
};
```

### V2ProviderHealthDTO

```ts
type V2ProviderHealthDTO = {
  provider: string;
  model: string;
  adapterId: string;
  available: boolean;
  capabilities: AgentRuntimeCapabilities;
  unavailableReason?: string;
  redactedError?: string;
};
```

## Routes

### Create Run

```http
POST /api/coordinator-v2/runs
```

Request: `CreateCoordinatorRunV2Request`

Response:

```ts
{
  run: CoordinatorRunV2DTO;
  created: boolean;
}
```

Errors:

- `400 INVALID_REQUEST`
- `401 UNAUTHENTICATED`
- `403 FORBIDDEN`
- `409 IDEMPOTENCY_CONFLICT`
- `503 BACKEND_UNAVAILABLE`

### Get Run Status

```http
GET /api/coordinator-v2/runs/:runId?sync=true
```

Response:

```ts
{
  run: CoordinatorRunV2DTO;
}
```

### Get Logs

```http
GET /api/coordinator-v2/runs/:runId/logs?tail=100&level=info
```

Response:

```ts
{
  runId: string;
  logs: RunLogV2DTO[];
}
```

### Continue Run

```http
POST /api/coordinator-v2/runs/:runId/continue
```

Request: `ContinueCoordinatorRunV2Request`

Response:

```ts
{
  run: CoordinatorRunV2DTO;
  message: RunMessageV2DTO;
  continuationQueued: boolean;
  nextAction: 'RESUME_NOW' | 'QUEUED_FOR_CHECKPOINT' | 'NEW_CONTINUATION_ROUND';
}
```

Errors:

- `404 RUN_NOT_FOUND`
- `409 RUN_TERMINAL`
- `400 EMPTY_CONTINUATION_TEXT`

### Answer Human Gate

```http
POST /api/coordinator-v2/runs/:runId/gates/:gateId/answer
```

Request: `AnswerHumanGateV2Request`

Response:

```ts
{
  run: CoordinatorRunV2DTO;
  gate: HumanGateV2DTO;
  continuationQueued: boolean;
}
```

Errors:

- `404 RUN_OR_GATE_NOT_FOUND`
- `409 GATE_NOT_OPEN`
- `409 RUN_TERMINAL`

### Cancel Run

```http
POST /api/coordinator-v2/runs/:runId/cancel
```

Request: `CancelCoordinatorRunV2Request`

Response:

```ts
{
  run: CoordinatorRunV2DTO;
  canceledTasks: WorkerTaskV2DTO[];
  backendCancellationAttempts: Array<{
    backendTaskId: string;
    success: boolean;
    message: string;
  }>;
}
```

### Get Report

```http
GET /api/coordinator-v2/runs/:runId/report
```

Response:

```ts
{
  runId: string;
  state: CoordinatorRunV2State;
  finalReport: SddDocumentDTO | null;
  documents: SddDocumentDTO[];
  workerTasks: WorkerTaskV2DTO[];
  humanGates: HumanGateV2DTO[];
  providerUsage: ProviderUsageDTO[];
  fallbackEvents: RunLogV2DTO[];
  residualRisks: string[];
}
```

### List Providers

```http
GET /api/coordinator-v2/providers
```

Response:

```ts
{
  providers: V2ProviderSummaryDTO[];
}
```

### Provider Health

```http
GET /api/coordinator-v2/providers/:provider/health?model=...
```

Response:

```ts
{
  health: V2ProviderHealthDTO;
}
```

## Error Contract

```ts
type V2ErrorResponse = {
  error: {
    code: string;
    message: string;
    runId?: string;
    taskId?: string;
    gateId?: string;
    provider?: string;
  };
};
```

Error messages must be redacted before persistence and response serialization.

### Stable Error Codes

API and CLI callers should key automation on `error.code`, not human-readable `message`.

| Code | HTTP | Meaning | Retry / Operator Action |
| --- | ---: | --- | --- |
| `INVALID_REQUEST` | 400 | Request body or query failed validation. | Fix inputs and retry. |
| `EMPTY_CONTINUATION_TEXT` | 400 | Continue command was submitted without non-empty text. | Provide `text`. |
| `EMPTY_GATE_ANSWER` | 400 | Human gate answer was submitted without non-empty text. | Provide `text`. |
| `UNAUTHENTICATED` | 401 | Existing auth middleware rejected or missed credentials. | Login or refresh credentials. |
| `FORBIDDEN` | 403 | Actor cannot access the requested run or provider operation. | Check membership/permissions. |
| `RUN_NOT_FOUND` | 404 | Run id does not exist. | Verify run id. |
| `RUN_OR_GATE_NOT_FOUND` | 404 | Run id or gate id does not exist for a gate answer. | Verify both ids. |
| `IDEMPOTENCY_CONFLICT` | 409 | Reused idempotency key does not match the original request. | Use the original payload or a new key. |
| `RUN_TERMINAL` | 409 | Run is canceled, timed out, or failed and cannot continue. | Create a new run. |
| `GATE_NOT_OPEN` | 409 | Human gate is already answered, canceled, or closed. | Refresh status before answering. |
| `BACKEND_UNAVAILABLE` | 503 | Mock/Hermes backend health or task creation failed. | Check backend configuration and retry. |
| `PROVIDER_UNAVAILABLE` | 503 | Requested provider has no usable key/adapter/model. | Configure the provider or enable explicit fallback. |
| `PROVIDER_FALLBACK_NOT_ALLOWED` | 409 | Runtime selected a different provider without fallback permission. | Retry with `allowFallback=true` only if acceptable. |
| `INTERNAL_ERROR` | 500 | Unexpected V2 service failure. | Inspect redacted logs and retry after fixing the cause. |

### Redaction Rules

Responses and persisted V2 logs must redact authorization headers, bearer/JWT-like values, `apiKey`/`api_key`/`token` query parameters, `api key:` or `secret=` style text, and object keys containing `secret`, `token`, `apiKey`, `authorization`, or `password`.
