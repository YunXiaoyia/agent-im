# Feature Specification: Terminal-First SDD Coordinator Execution V2

**Feature Branch**: `001-terminal-sdd-coordinator-v2`

**Created**: 2026-05-26

**Status**: Draft

**Input**: User description: "Implement Terminal-First SDD Coordinator Execution V2 in agent-im. V2 is a new CLI-first SDD multi-agent execution foundation that preserves existing IM, @mention, A2A, CollaborationRun, workroom, workspace, provider runtime, and mock-provider behavior. A user creates a run from a terminal question; a PM/Coordinator drafts SDD spec, plan, and tasks, dispatches flat Worker tasks through a Hermes Kanban / hermes-agent-team style backend, tracks provider use, failures, conflicts, human gates, cancellation, continuation, and final reports. Web/IM are deferred thin viewers over the same persisted state."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Create, Chat, and Inspect a CLI-First SDD Run (Priority: P1)

As a developer or PM debugging multi-agent execution, I can start a V2 run from the terminal with a natural-language requirement, enter an interactive terminal session by default, and immediately see the run id, current stage, generated SDD document locations, initial worker queue, provider selection, and traceable task identifiers without opening the web UI.

**Why this priority**: This is the minimum useful terminal-first workflow and proves that the V2 run has a durable source of truth instead of relying on transient terminal output.

**Independent Test**: Can be tested by creating one run with the default mock provider path, sending an additional interactive input, exiting the terminal session, polling status, and confirming that the run record, conversation input history, SDD document records, task records, provider summary, and logs remain visible after the command exits.

**Acceptance Scenarios**:

1. **Given** the system is running with mock execution enabled, **When** a user runs `pnpm v2:run --question "..."`, **Then** the terminal shows a stable run id, current stage, SDD document paths, provider summary, and any created parent or worker task ids, then remains in an interactive session unless `--no-interactive` is used.
2. **Given** a V2 run was created earlier, **When** the user runs `pnpm v2:status <runId>`, **Then** the terminal shows the current stage, SDD document status, worker task list, Hermes task ids when available, task states, provider usage, fallback state, errors, blocked/conflict state, and open human gates.
3. **Given** the user asks for logs for a known run, **When** the user runs `pnpm v2:logs <runId>`, **Then** logs are shown in chronological order with run id, stage, task id, provider, backend task id, severity, message, and redacted error details.
4. **Given** a V2 run already exists, **When** the user runs `pnpm v2:continue <runId> --text "..."`, **Then** the input is appended to the same run conversation and the Coordinator resumes or queues the next action without creating a duplicate run.

---

### User Story 2 - Coordinate Flat Parallel Worker Execution (Priority: P1)

As a coordinator user, I want the PM/Coordinator to transform the requirement into SDD spec, plan, and tasks, then dispatch independent work to multiple Workers in parallel while keeping the Coordinator responsible for synthesis and decision-making.

**Why this priority**: The feature exists to validate a Coordinator + Workers execution model, not just to generate documents or run a single agent.

**Independent Test**: Can be tested by creating a run whose generated task set contains independent tasks, verifying that multiple worker tasks enter queued/running states without waiting for each other, and confirming the final report is a Coordinator synthesis rather than a raw concatenation of Worker outputs.

**Acceptance Scenarios**:

1. **Given** a requirement with multiple independent work items, **When** the Coordinator finishes planning, **Then** the system creates SDD spec, plan, and tasks records and queues independent Worker tasks for parallel execution where dependency rules permit.
2. **Given** Worker tasks are dispatched, **When** the user checks status, **Then** each task shows its local task id, backend task id, assignee/worker role, provider, state, timestamps, dependency relationship, and latest summary or failure reason.
3. **Given** all required Worker tasks succeed, **When** the Coordinator reviews their results, **Then** the run reaches `COMPLETED` and exposes a final report with decisions, completed work, validation evidence, artifacts, residual risks, and follow-up recommendations.
4. **Given** implementation work completed, **When** validation is required, **Then** validation tasks are assigned to a separate Worker from the implementation Worker by default.

---

### User Story 3 - Handle Partial Failure, Conflicts, and Human Gates (Priority: P1)

As a developer debugging a long-running multi-agent run, I can see when a Worker fails, when results conflict, or when the Coordinator needs user input, then answer the gate from the terminal and continue without losing successful work.

**Why this priority**: Long-running multi-agent execution is only debuggable if blocked and partial states are explicit, recoverable, and persisted.

**Independent Test**: Can be tested with mock fixtures that force one Worker failure, one conflict, and one missing-information gate, then checking status, answering the gate, and confirming continuation resumes from persisted state.

**Acceptance Scenarios**:

1. **Given** at least one Worker succeeds and at least one Worker fails, **When** the Coordinator reviews the results, **Then** the run enters `PARTIAL`, preserves successful outputs, records failure reasons, and lists retry or manual-resolution options.
2. **Given** Worker outputs disagree on a material decision, **When** the Coordinator detects the conflict, **Then** the run enters `CONFLICTED` or opens a `HumanGateV2` with the conflict summary, candidate choices, evidence links, and continuation instructions.
3. **Given** a run has an open human gate, **When** the user runs `pnpm v2:answer <runId> <gateId> --text "..."`, **Then** the answer is persisted, the gate is marked answered, and the run continues from the blocked stage without duplicating completed Worker tasks.
4. **Given** required information, permission, budget, external service availability, or high-risk action approval is missing, **When** the Coordinator reaches that decision point, **Then** it creates a `HumanGateV2` instead of guessing or silently proceeding.

---

### User Story 4 - Cancel and Recover Long-Running Work (Priority: P2)

As a terminal user, I can cancel an in-flight V2 run and trust that incomplete local and backend tasks are canceled or clearly marked canceled while completed artifacts remain available for inspection.

**Why this priority**: Long tasks need an operator-controlled stop path before broader UI integration.

**Independent Test**: Can be tested by creating a run with mock long-running tasks, canceling it from the terminal, and verifying status, backend cancellation attempts, and final report behavior.

**Acceptance Scenarios**:

1. **Given** a run has queued or running Worker tasks, **When** the user runs `pnpm v2:cancel <runId>`, **Then** the run moves to `CANCELED`, unfinished Worker tasks move to `CANCELED` or an equivalent terminal failed state, and backend cancellation attempts are visible in logs.
2. **Given** some Worker tasks already completed before cancellation, **When** the user requests `pnpm v2:report <runId>`, **Then** the report identifies completed outputs, canceled work, unverified work, and whether the report is final or partial.

---

### User Story 5 - Validate Provider Availability and Explicit Fallback (Priority: P2)

As a developer preparing manual provider acceptance, I can list configured providers, check Qwen and DeepSeek health, and see clear non-secret errors when keys are missing or invalid.

**Why this priority**: Real providers are required for manual acceptance, but the mock path must remain stable for automated tests.

**Independent Test**: Can be tested with and without provider environment variables by running provider list and health commands, plus one manual invocation for each real provider when credentials are available.

**Acceptance Scenarios**:

1. **Given** no real-provider keys are configured, **When** the user runs `pnpm v2:provider-health qwen` or `pnpm v2:provider-health deepseek`, **Then** the terminal reports the missing configuration by provider name without printing secret values.
2. **Given** valid provider credentials are configured, **When** the user runs the provider health command, **Then** the terminal reports availability, model/runtime identity, latency class, and whether the provider can be used for V2 runs.
3. **Given** a run requests more than one provider, **When** fallback is not explicitly allowed, **Then** provider failure does not silently switch providers and the blocked or failed state is visible in status and logs.
4. **Given** fallback is explicitly allowed, **When** fallback occurs, **Then** the original provider, fallback provider, reason, time, and affected task are visible in status, logs, and report metadata.

---

### User Story 6 - Preserve Existing Collaboration Behavior (Priority: P2)

As an existing agent-im user, I can continue using IM, group chat, @Agent mention, A2A handoff, old `CollaborationRun`, workroom, workspace, and provider runtime flows while V2 exists as a separate mainline capability.

**Why this priority**: V2 must not regress the already working collaboration product surface.

**Independent Test**: Can be tested by running existing regression tests and a manual smoke flow for @mention, A2A, and old collaboration after V2 contracts are added.

**Acceptance Scenarios**:

1. **Given** existing IM and @mention flows are configured, **When** a user mentions an Agent in a chat, **Then** the existing `AgentInvocation` behavior remains unchanged.
2. **Given** an old collaboration run flow exists, **When** a user creates or observes that run, **Then** the old `CollaborationRun` API and state behavior remain available and are not replaced by V2.
3. **Given** V2 produces persisted state, **When** future Web or IM viewers need to display it, **Then** they can read the same V2 source of truth without requiring CLI logs as the only state source.

### Edge Cases

- Hermes backend is unavailable, misconfigured, or returns an invalid task id while a run is being created.
- Hermes backend accepts a parent task but fails to create one or more Worker tasks.
- Backend task state differs from local task state during polling or continuation.
- A provider key is missing, invalid, expired, or rejected mid-task.
- Fallback is requested by configuration but not allowed for the run.
- A Worker tries to dispatch another Worker or otherwise violates the flat Coordinator + Workers rule.
- The Coordinator attempts to complete a run by forwarding Worker output without synthesis.
- A validation task is assigned to the same Worker that produced the implementation result.
- The user answers a human gate after the run was canceled or timed out.
- The user exits an interactive terminal session while Workers keep running.
- The user continues a completed run and expects a new continuation round instead of overwriting the previous final report.
- The user cancels during SDD drafting, during Worker dispatch, while reviewing partial results, or while waiting for human input.
- A terminal command references an unknown run id, task id, or gate id.
- Logs contain provider errors, prompts, or environment-derived values that must be redacted.
- Existing IM, @mention, A2A, WebSocket, workroom, workspace, provider runtime, and old collaboration tests run while V2 entities are present.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST allow a user to create a V2 SDD Coordinator run from the terminal using a natural-language question and optional provider list, entering interactive terminal mode by default unless the user requests non-interactive mode.
- **FR-002**: System MUST create V2 as a separate run model from the legacy collaboration model, and MUST NOT replace or alter existing IM, @mention, A2A, workroom, workspace, provider runtime, or legacy collaboration behavior.
- **FR-003**: System MUST persist a `CoordinatorRunV2` record for every V2 run with run id, initiating user or operator context, original question, current stage, terminal status, provider selection, fallback policy, timestamps, cancellation state, and final outcome.
- **FR-004**: System MUST persist `SddDocument` records for spec, plan, tasks, and final report, including document type, status, version, content location, summary, provenance, and relation to the V2 run.
- **FR-005**: System MUST persist `WorkerTaskV2` records for every Coordinator-dispatched task, including title, prompt/brief, role, dependency metadata, local state, backend task id, provider, assignee, result summary, artifact references, failure reason, and timestamps.
- **FR-006**: System MUST persist `HumanGateV2` records for any required user confirmation, missing information, permission check, budget question, conflict resolution, or high-risk action decision.
- **FR-007**: System MUST expose terminal commands for run creation, interactive input, continuation by run id, status, logs, human-gate answer, cancellation, report retrieval, provider listing, and provider health checks.
- **FR-008**: Terminal status output MUST show run id, current stage, SDD document paths, Worker task list, Hermes task ids where present, task states, provider usage, fallback state, errors, blocked state, conflict state, human gates, final report availability, and artifact paths.
- **FR-009**: System MUST define typed contracts for V2 API payloads, CLI command inputs/outputs, shared run/task/gate/provider types, WebSocket or event payloads for future thin viewers, database entities, provider capability metadata, and execution backend status mapping.
- **FR-010**: System MUST keep the durable source of truth in persisted agent-im state plus backend task state, and MUST NOT treat terminal logs as the only source of run state.
- **FR-011**: Coordinator behavior MUST be limited to understanding the requirement, generating SDD spec/plan/tasks, dispatching Workers, monitoring results, detecting failures/conflicts, opening human gates, and synthesizing reports.
- **FR-012**: Worker behavior MUST NOT include dispatching additional Workers; the execution graph MUST remain a flat Coordinator + Workers structure.
- **FR-013**: Independent Worker tasks MUST be dispatched in parallel where dependencies permit, and dependent tasks MUST show their dependency relationship in status output.
- **FR-014**: Validation tasks SHOULD be assigned to a different Worker from the Worker that produced the implementation result unless the user explicitly overrides this with a recorded reason.
- **FR-015**: Coordinator final output MUST synthesize Worker results into decisions, evidence, artifacts, risks, and next steps, and MUST NOT expose only raw Worker output as the final report.
- **FR-016**: System MUST create a Hermes-style parent task for each V2 run when the Hermes execution backend is selected.
- **FR-017**: System MUST create Hermes-style Worker tasks for dispatched Workers and persist the mapping between `WorkerTaskV2` and the backend task id.
- **FR-018**: System MUST synchronize backend task status, result, summary, blocked reason, failure reason, and log references into V2 run state.
- **FR-019**: If the execution backend is unavailable or cannot provide required task state, the affected run MUST enter `BLOCKED` or `FAILED` with a visible reason and MUST NOT silently succeed.
- **FR-020**: System MUST support cancellation of V2 runs and best-effort cancellation or terminal marking of unfinished backend tasks.
- **FR-021**: System MUST support continuation after a human gate answer and explicit `v2:continue <runId>` user input without duplicating already completed Worker tasks.
- **FR-022**: `CoordinatorRunV2` states MUST include drafting, planning, dispatching, running, reviewing, completed, partial, blocked, conflicted, canceled, timed out, and failed outcomes.
- **FR-023**: `WorkerTaskV2` states MUST include pending, queued, running, completed, failed, blocked, canceled, and timed out outcomes.
- **FR-024**: Mock provider execution MUST remain the default automated-test path for V2, including run creation, task execution, failure simulation, conflict simulation, human gate simulation, cancellation, and report generation.
- **FR-025**: Real-provider manual acceptance MUST support Qwen and DeepSeek through OpenAI-compatible behavior, with Qwen configured by `DASHSCOPE_API_KEY` and DeepSeek configured by `DEEPSEEK_API_KEY`.
- **FR-026**: Provider health and invocation failures MUST produce clear provider-scoped errors without exposing API keys, token values, authorization headers, or other secrets.
- **FR-027**: Provider fallback MUST occur only when explicitly allowed for the run or command, and fallback events MUST be visible in status, logs, and report metadata.
- **FR-028**: CLI logs MUST include enough structured detail to reproduce run progression, including run id, stage, local task id, backend task id, provider, fallback decision, gate id, severity, timestamp, and redacted error code or reason.
- **FR-029**: System MUST expose enough event or WebSocket contract information for future Web/IM thin viewers to read V2 state without driving the execution flow.
- **FR-030**: System MUST maintain authentication, authorization, and side-effect controls for protected run creation, provider invocation, backend task creation, cancellation, continuation, artifact access, and destructive or high-risk operations.
- **FR-031**: System MUST retain successful results and failure details when a run enters `PARTIAL`, `BLOCKED`, `CONFLICTED`, `TIMED_OUT`, `CANCELED`, or `FAILED`.
- **FR-032**: System MUST make SDD-generated artifacts discoverable from terminal report and status output.
- **FR-033**: System MUST provide automated regression coverage proving existing IM, @mention, A2A, old collaboration, mock provider, and provider runtime behavior remain compatible with V2 additions.
- **FR-034**: System MUST document manual acceptance steps for Qwen and DeepSeek health and invocation paths, including required environment variables and expected non-secret failure messages.

### Key Entities *(include if feature involves data)*

- **CoordinatorRunV2**: A durable record for one terminal-created SDD multi-agent run. It owns the original question, stage, lifecycle state, provider selection, fallback policy, backend parent task mapping, SDD documents, Worker tasks, human gates, logs, final report, and artifact references.
- **SddDocument**: A versioned SDD artifact belonging to a V2 run. It represents spec, plan, tasks, or final report content and stores document type, lifecycle status, location, summary, provenance, generated-at time, and validation status.
- **WorkerTaskV2**: A Coordinator-created unit of Worker work. It stores local task identity, assignment role, dependencies, backend task mapping, provider used, execution state, result summary, artifacts, blocked or failure reason, and timing data.
- **HumanGateV2**: A persisted human decision point. It stores gate type, question, context, options if any, risk level, requested action, status, answer text, answer author, answer time, and continuation metadata.
- **ExecutionBackend**: An abstraction for a durable task backend. It exposes backend identity, health, parent-task creation, worker-task creation, task status synchronization, logs, result retrieval, cancellation, and continuation support.
- **HermesBackendTaskMapping**: The association between agent-im V2 records and Hermes-style task ids, including parent, worker, review, human-input, and continuation roles.
- **ProviderRuntimeSelection**: The provider choice and runtime capability record for each run or Worker task, including requested provider, actual provider, fallback permission, fallback result, health status, and non-secret failure information.
- **RunLogV2**: A structured event or log entry for V2 execution, including run id, stage, task id, gate id, backend task id, provider, severity, message, redacted error, timestamp, and operator-visible metadata.
- **RunMessageV2**: A persisted user/Coordinator conversation entry for the V2 run, including interactive input, `v2:continue` input, gate answers, Coordinator summaries, and timestamps.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 95% of mock V2 runs created from the terminal display a run id, current stage, SDD document locations, and initial status within 5 seconds on a local development machine.
- **SC-002**: A mock run with at least three independent Worker tasks shows at least two tasks in queued or running states concurrently before any final review begins.
- **SC-003**: 100% of V2 runs that complete successfully expose spec, plan, tasks, final report, Worker task summaries, provider usage, and artifact paths through terminal status or report commands.
- **SC-004**: In controlled mock failure tests, 100% of partial-failure runs enter `PARTIAL` and preserve both successful Worker results and failed Worker reasons.
- **SC-005**: In controlled mock gate tests, 100% of missing-information, conflict, or high-risk scenarios create a visible human gate and can continue after a terminal answer without duplicating completed Worker tasks.
- **SC-006**: 100% of canceled mock runs mark the run and all unfinished Worker tasks as canceled or terminally stopped within 10 seconds of cancellation.
- **SC-007**: 100% of provider health checks for missing Qwen or DeepSeek keys identify the missing provider configuration without printing secret values.
- **SC-008**: Existing automated tests for IM, @mention, A2A, old collaboration, provider runtime, and mock provider behavior continue to pass after V2 contracts are introduced.
- **SC-009**: A manual Qwen and DeepSeek acceptance run can validate provider health and one invocation each when credentials are present, while the automated test suite remains independent of real providers.
- **SC-010**: Operator-facing logs for every V2 run include enough structured identifiers to reconstruct run stage transitions, Worker task transitions, provider decisions, fallback decisions, human gates, and backend task mappings.

## Constitution Alignment *(mandatory)*

- **Conversation Slice**: The primary slice is interactive terminal-to-Coordinator-to-Workers-to-terminal: a developer submits a requirement, continues the same run by terminal input or `v2:continue`, the Coordinator creates SDD artifacts, dispatches parallel Workers through a durable backend, handles gates or failures, synthesizes a final report, and exposes progress through terminal commands. Future Web/IM viewers are read-only or thin viewers over the same V2 state in this phase.
- **Typed Contracts**: V2 affects shared run/task/gate/provider status types, CLI command input/output shapes, API payloads for run lifecycle and provider health, event/WebSocket payloads for future viewers, persisted database entities for `CoordinatorRunV2`, `SddDocument`, `WorkerTaskV2`, `HumanGateV2`, `RunLogV2`, provider runtime capability metadata, and `ExecutionBackend` status/result mapping.
- **Quality Gates**: Required gates include unit tests for state transitions and provider errors, integration tests for mock run lifecycle, task dispatch, backend mapping, status/log/report commands, human gate continuation, cancellation, partial failure, conflict handling, and regression tests for IM, @mention, A2A, old collaboration, workroom/workspace, provider runtime, and mock provider behavior. Manual evidence is required for Qwen and DeepSeek health/invoke because real providers are not the default automated path.
- **Secure Control**: Secrets must come from approved environment variables and must never be logged or shown. Run creation, backend task creation, cancellation, continuation, artifact access, provider invocation, fallback, and high-risk actions require explicit authorization or a documented local development control path. Fallback must be explicit. Human gates are required for missing information, permission, budget, conflict, and high-risk actions.
- **Observability**: V2 must persist structured run logs, state transitions, backend parent and worker task ids, provider choices, fallback events, redacted errors, blocked reasons, conflict summaries, human gate lifecycle, cancellation attempts, final report metadata, and artifact references. Silent backend failure, provider fallback, or task loss is not allowed.

## Assumptions

- V2 first phase is CLI-first and terminal-debuggable; full Web UI and IM-native management are out of scope except for preserving or defining thin-viewer contracts.
- Existing authentication and workspace concepts are reused; the first phase may run in trusted local developer mode but must still define protected-operation boundaries.
- Mock provider remains the default path for automated tests and local deterministic validation.
- Qwen and DeepSeek real-provider acceptance is manual and depends on the operator setting `DASHSCOPE_API_KEY` and `DEEPSEEK_API_KEY`.
- Hermes-style backend availability is an operational dependency when selected; if unavailable, V2 reports `BLOCKED` or `FAILED` rather than simulating success.
- The first backend implementation follows Hermes Kanban / hermes-agent-team semantics: parent task, worker tasks, review/checkpoint state, human-input continuation, status sync, and cancellation where supported.
- SDD documents may be stored as persisted artifact content, file paths, or both, but terminal output must reveal stable document locations or identifiers.
- Provider fallback defaults to disabled unless the user or run configuration explicitly permits it.
- Worker assignment identity may be logical in mock mode and provider/profile-backed in real mode, but task state and provider usage must remain visible.
