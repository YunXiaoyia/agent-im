# Event Contract: Terminal-First SDD Coordinator Execution V2

V2 events are read-only progress notifications for future Web/IM thin viewers. The CLI remains the first-phase control surface.

## Server-to-Client Events

Add the following typed events to shared Socket.IO contracts.

### `coordinator-v2:update`

Emitted when run stage/state, documents, tasks, gates, provider usage, or backend mappings change.

```ts
type CoordinatorV2UpdatePayload = {
  run: CoordinatorRunV2DTO;
  changed: Array<'run' | 'document' | 'task' | 'gate' | 'backend' | 'provider' | 'report'>;
};
```

### `coordinator-v2:message`

Emitted when interactive input, `v2:continue`, a gate answer, or a Coordinator summary is appended to the run conversation.

```ts
type CoordinatorV2MessagePayload = {
  runId: string;
  message: RunMessageV2DTO;
};
```

### `coordinator-v2:log`

Emitted for operator-visible structured log entries.

```ts
type CoordinatorV2LogPayload = {
  runId: string;
  log: RunLogV2DTO;
};
```

### `coordinator-v2:gate`

Emitted when a human gate opens, is answered, is canceled, or expires.

```ts
type CoordinatorV2GatePayload = {
  runId: string;
  gate: HumanGateV2DTO;
};
```

## Client-to-Server Events

No new V2 control events are required in phase one. Terminal/API commands own run creation, answer, cancellation, provider health, and reporting. Future thin viewers may subscribe to existing thread rooms or a run-specific room if implemented.

## Room and Access Rules

- A client may receive V2 events only if it can access the run through the same API authorization rules.
- Future run rooms should use `coordinator-v2:<runId>` naming.
- Events must not contain secrets or raw provider request/response bodies.

## Event Ordering

- Persist state and log records before emitting events.
- Events are best-effort notifications; API status remains the source of truth.
- Clients must tolerate missing events by refetching run status.
