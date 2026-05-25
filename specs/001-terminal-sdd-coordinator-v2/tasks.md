# Tasks: Terminal-First SDD Coordinator Execution V2

**Input**: Design documents from `specs/001-terminal-sdd-coordinator-v2/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Required by the feature specification and constitution. Behavioral, provider, orchestration, permission, observability, and regression changes must include automated tests with mock provider/backend as the default path. Qwen and DeepSeek remain manual acceptance paths.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Prepare package scripts, directories, and test fixtures required by all V2 stories.

- [ ] T001 Create V2 source directories in `apps/api/src/domains/coordinator-v2/`, `apps/api/src/cli/`, and `apps/api/src/services/coordinator-v2/`
- [ ] T002 Add root `v2:run`, `v2:status`, `v2:logs`, `v2:answer`, `v2:cancel`, `v2:report`, `v2:providers`, and `v2:provider-health` scripts in `package.json`
- [ ] T003 Add matching API package CLI scripts that call `tsx src/cli/coordinator-v2.ts` in `apps/api/package.json`
- [ ] T004 [P] Create mock V2 test fixture helpers in `apps/api/tests/helpers/coordinatorV2Harness.ts`
- [ ] T005 [P] Create V2 contract test fixture data in `apps/api/tests/fixtures/coordinator-v2.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared contracts, persistence, backend interface, provider policy, and route registration that all user stories depend on.

**CRITICAL**: No user story work can begin until this phase is complete.

- [ ] T006 Define V2 enums, DTOs, request/response contracts, provider usage contracts, and error contracts in `packages/shared/src/types.ts`
- [ ] T007 Define read-only V2 Socket.IO event payloads in `packages/shared/src/events.ts`
- [ ] T008 Export V2 shared contracts from `packages/shared/src/index.ts`
- [ ] T009 Add Prisma models for `CoordinatorRunV2`, `SddDocument`, `WorkerTaskV2`, `HumanGateV2`, `HermesBackendTaskMapping`, and `RunLogV2` in `apps/api/prisma/schema.prisma`
- [ ] T010 Create Prisma migration for V2 tables and indexes in `apps/api/prisma/migrations/20260526000000_add_coordinator_v2/migration.sql`
- [ ] T011 Implement V2 repository CRUD and DTO mappers in `apps/api/src/services/coordinator-v2/coordinator-v2-repo.ts`
- [ ] T012 Implement V2 structured log redaction and persistence in `apps/api/src/services/coordinator-v2/coordinator-v2-logs.ts`
- [ ] T013 Implement `ExecutionBackend` types and backend registry in `apps/api/src/services/coordinator-v2/execution-backend.ts`
- [ ] T014 Implement deterministic mock execution backend with success, failure, conflict, gate, timeout, and cancellation fixtures in `apps/api/src/services/coordinator-v2/mock-execution-backend.ts`
- [ ] T015 Implement Hermes execution backend shell/adapter skeleton and status mapping in `apps/api/src/services/coordinator-v2/hermes-execution-backend.ts`
- [ ] T016 Implement SDD document creation/update helpers in `apps/api/src/services/coordinator-v2/sdd-document-service.ts`
- [ ] T017 Implement provider selection, health lookup, and explicit fallback policy helpers reusing `agentRuntimeRegistry` in `apps/api/src/services/coordinator-v2/provider-policy.ts`
- [ ] T018 Implement V2 route validation schemas and error response helpers in `apps/api/src/domains/coordinator-v2/routes.ts`
- [ ] T019 Register V2 API routes in `apps/api/src/index.ts`
- [ ] T020 Add V2 event emission helpers without client control events in `apps/api/src/websocket/index.ts`

**Checkpoint**: Shared contracts, database, backend abstraction, provider policy, and route skeletons exist and user-story implementation can begin.

---

## Phase 3: User Story 1 - Create and Inspect a CLI-First SDD Run (Priority: P1) MVP

**Goal**: A developer can create a mock V2 run from the terminal and inspect durable status/logs after the command exits.

**Independent Test**: Run `pnpm v2:run --question "..." --backend mock --providers mock`, then `pnpm v2:status <runId>` and `pnpm v2:logs <runId>`; verify run id, stage, document paths, worker list, backend ids, provider summary, and redacted logs are visible.

### Tests for User Story 1

- [ ] T021 [P] [US1] Add shared contract tests for V2 DTOs and events in `apps/api/tests/coordinator-v2-contracts.test.ts`
- [ ] T022 [P] [US1] Add API integration tests for create/status/logs mock run flow in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T023 [P] [US1] Add CLI tests for `v2:run`, `v2:status`, and `v2:logs` JSON output in `apps/api/tests/coordinator-v2-cli.test.ts`
- [ ] T024 [P] [US1] Add repository persistence tests for run/doc/task/log records in `apps/api/tests/coordinator-v2-repo.test.ts`

### Implementation for User Story 1

- [ ] T025 [US1] Implement `createCoordinatorRunV2`, `getCoordinatorRunV2Status`, and `listCoordinatorRunV2Logs` in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T026 [US1] Implement initial Coordinator drafting/planning mock workflow that creates spec, plan, tasks, and initial worker records in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T027 [US1] Implement create/status/logs API handlers in `apps/api/src/domains/coordinator-v2/routes.ts`
- [ ] T028 [US1] Implement CLI argument parsing and output rendering for `run`, `status`, and `logs` in `apps/api/src/cli/coordinator-v2.ts`
- [ ] T029 [US1] Add readable terminal formatting helpers for run status, worker tasks, documents, providers, backend ids, and logs in `apps/api/src/cli/coordinator-v2.ts`
- [ ] T030 [US1] Emit and persist structured logs for run creation, document generation, backend parent mapping, provider selection, and status sync in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T031 [US1] Add V2 route registration and auth handling tests for local/API access in `apps/api/tests/coordinator-v2.test.ts`

**Checkpoint**: User Story 1 is independently functional as the MVP terminal-first status/log loop.

---

## Phase 4: User Story 2 - Coordinate Flat Parallel Worker Execution (Priority: P1)

**Goal**: Coordinator generates SDD tasks, dispatches independent Worker tasks through the backend in parallel, and synthesizes a final report rather than forwarding raw Worker output.

**Independent Test**: Create a mock run with at least three independent tasks; verify multiple tasks queue/run concurrently, validation uses a separate Worker, and final report is synthesized after review.

### Tests for User Story 2

- [ ] T032 [P] [US2] Add backend contract tests for parent/worker task creation and status mapping in `apps/api/tests/coordinator-v2-backend.test.ts`
- [ ] T033 [P] [US2] Add service tests for parallel independent Worker dispatch in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T034 [P] [US2] Add service tests preventing Worker-to-Worker recursive dispatch in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T035 [P] [US2] Add service tests requiring validation tasks to use a separate Worker identity in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T036 [P] [US2] Add final report synthesis tests that reject raw Worker-output concatenation in `apps/api/tests/coordinator-v2.test.ts`

### Implementation for User Story 2

- [ ] T037 [US2] Implement Coordinator task planning and dependency extraction for mock SDD tasks in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T038 [US2] Implement parallel Worker dispatch orchestration and backend mapping persistence in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T039 [US2] Implement backend sync-to-worker-state projection in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T040 [US2] Implement flat Coordinator + Workers validation rules in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T041 [US2] Implement validation-worker assignment guard and override logging in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T042 [US2] Implement Coordinator review and synthesized final report generation in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T043 [US2] Implement report API handler for completed runs in `apps/api/src/domains/coordinator-v2/routes.ts`
- [ ] T044 [US2] Implement `pnpm v2:report` CLI rendering for final report, artifacts, worker summaries, provider usage, and residual risks in `apps/api/src/cli/coordinator-v2.ts`

**Checkpoint**: User Story 2 is independently functional with mock parallel workers and synthesized final reports.

---

## Phase 5: User Story 3 - Handle Partial Failure, Conflicts, and Human Gates (Priority: P1)

**Goal**: Runs explicitly expose partial failures, conflicts, and human gates; terminal answers persist and continue without duplicating completed work.

**Independent Test**: Use mock fixtures for one Worker failure, one conflict, and one missing-info gate; verify `PARTIAL`, `CONFLICTED`/gate, answer continuation, and no duplicate completed Worker tasks.

### Tests for User Story 3

- [ ] T045 [P] [US3] Add partial failure lifecycle tests in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T046 [P] [US3] Add conflict detection and HumanGateV2 creation tests in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T047 [P] [US3] Add human gate answer and continuation API tests in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T048 [P] [US3] Add CLI tests for `v2:answer` and blocked/conflicted status output in `apps/api/tests/coordinator-v2-cli.test.ts`
- [ ] T049 [P] [US3] Add redaction tests for gate/provider/backend errors in `apps/api/tests/coordinator-v2.test.ts`

### Implementation for User Story 3

- [ ] T050 [US3] Implement partial failure review transition and successful-result preservation in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T051 [US3] Implement conflict detection, conflict summary persistence, and gate creation in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T052 [US3] Implement `HumanGateV2` open/answer/cancel validation in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T053 [US3] Implement continuation after human gate answer without duplicating completed Worker tasks in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T054 [US3] Implement answer-gate API handler in `apps/api/src/domains/coordinator-v2/routes.ts`
- [ ] T055 [US3] Implement `pnpm v2:answer` CLI command and gate rendering in `apps/api/src/cli/coordinator-v2.ts`
- [ ] T056 [US3] Emit V2 gate and log events for open/answered/conflicted states in `apps/api/src/websocket/index.ts`

**Checkpoint**: User Story 3 is independently functional for partial failure, conflict, human gate, and continuation scenarios.

---

## Phase 6: User Story 4 - Cancel and Recover Long-Running Work (Priority: P2)

**Goal**: A terminal user can cancel an active run and inspect canceled/partial artifacts afterward.

**Independent Test**: Create a mock long-running run, cancel it, confirm unfinished tasks are canceled or terminal, backend cancellation attempts are logged, and report output identifies completed vs canceled work.

### Tests for User Story 4

- [ ] T057 [P] [US4] Add cancellation service tests for queued/running Worker tasks in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T058 [P] [US4] Add backend cancellation attempt tests in `apps/api/tests/coordinator-v2-backend.test.ts`
- [ ] T059 [P] [US4] Add CLI tests for `v2:cancel` and canceled report output in `apps/api/tests/coordinator-v2-cli.test.ts`

### Implementation for User Story 4

- [ ] T060 [US4] Implement `cancelCoordinatorRunV2` service logic and terminal state transitions in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T061 [US4] Implement best-effort backend cancellation loop and cancellation logs in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T062 [US4] Implement cancel API handler in `apps/api/src/domains/coordinator-v2/routes.ts`
- [ ] T063 [US4] Implement `pnpm v2:cancel` CLI command and canceled/partial report rendering in `apps/api/src/cli/coordinator-v2.ts`

**Checkpoint**: User Story 4 is independently functional for terminal cancellation and recovery reporting.

---

## Phase 7: User Story 5 - Validate Provider Availability and Explicit Fallback (Priority: P2)

**Goal**: Developers can list providers, check Qwen/DeepSeek health, and observe explicit fallback or blocked failures without secret leakage.

**Independent Test**: Run provider list/health commands with missing and valid env vars; verify non-secret errors, manual Qwen/DeepSeek availability, and explicit fallback visibility.

### Tests for User Story 5

- [ ] T064 [P] [US5] Add provider list and health API tests for mock, qwen, and deepseek in `apps/api/tests/coordinator-v2-provider.test.ts`
- [ ] T065 [P] [US5] Add missing-key redaction tests for Qwen and DeepSeek in `apps/api/tests/coordinator-v2-provider.test.ts`
- [ ] T066 [P] [US5] Add explicit fallback disabled/enabled tests in `apps/api/tests/coordinator-v2-provider.test.ts`
- [ ] T067 [P] [US5] Add CLI tests for `v2:providers` and `v2:provider-health` in `apps/api/tests/coordinator-v2-cli.test.ts`

### Implementation for User Story 5

- [ ] T068 [US5] Implement provider listing DTOs using existing `agentRuntimeRegistry` in `apps/api/src/services/coordinator-v2/provider-policy.ts`
- [ ] T069 [US5] Implement Qwen and DeepSeek provider health response mapping with redacted unavailable reasons in `apps/api/src/services/coordinator-v2/provider-policy.ts`
- [ ] T070 [US5] Enforce V2 explicit fallback policy during run and task provider selection in `apps/api/src/services/coordinator-v2/provider-policy.ts`
- [ ] T071 [US5] Persist provider usage and fallback events in `RunLogV2` through `apps/api/src/services/coordinator-v2/coordinator-v2-logs.ts`
- [ ] T072 [US5] Implement providers and provider-health API handlers in `apps/api/src/domains/coordinator-v2/routes.ts`
- [ ] T073 [US5] Implement `pnpm v2:providers` and `pnpm v2:provider-health` CLI commands in `apps/api/src/cli/coordinator-v2.ts`
- [ ] T074 [US5] Document manual Qwen/DeepSeek acceptance evidence fields in `specs/001-terminal-sdd-coordinator-v2/quickstart.md`

**Checkpoint**: User Story 5 is independently functional for provider health and explicit fallback observability.

---

## Phase 8: User Story 6 - Preserve Existing Collaboration Behavior (Priority: P2)

**Goal**: Existing IM, @mention, A2A, provider runtime, old collaboration, workroom, workspace, and WebSocket behavior remains unchanged while V2 exists separately.

**Independent Test**: Run existing regression tests and smoke flows after V2 contracts/entities/routes are present.

### Tests for User Story 6

- [ ] T075 [P] [US6] Add regression assertions that legacy collaboration API routes still return unchanged shapes in `apps/api/tests/coordinator-v2-regression.test.ts`
- [ ] T076 [P] [US6] Add regression assertions that @mention and A2A dispatch states are unchanged in `apps/api/tests/coordinator-v2-regression.test.ts`
- [ ] T077 [P] [US6] Add regression assertions that provider runtime mock fallback metrics remain isolated from V2 fallback policy in `apps/api/tests/coordinator-v2-regression.test.ts`
- [ ] T078 [P] [US6] Add WebSocket type compatibility tests for legacy events plus V2 read-only events in `apps/api/tests/coordinator-v2-regression.test.ts`

### Implementation for User Story 6

- [ ] T079 [US6] Keep V2 routes under `/api/coordinator-v2` without modifying existing collaboration route behavior in `apps/api/src/index.ts`
- [ ] T080 [US6] Ensure V2 Prisma relations do not add required fields to existing `User`, `Thread`, `AgentInvocation`, or `CollaborationRun` write paths in `apps/api/prisma/schema.prisma`
- [ ] T081 [US6] Ensure V2 event additions do not require existing web clients to handle new events in `packages/shared/src/events.ts`
- [ ] T082 [US6] Update `apps/web/src/services/socket.ts` only if TypeScript requires compatibility with added read-only V2 events
- [ ] T083 [US6] Run and record legacy regression commands from `quickstart.md` in `specs/001-terminal-sdd-coordinator-v2/quickstart.md`

**Checkpoint**: User Story 6 proves V2 is isolated from existing collaboration behavior.

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: Final validation, documentation, hardening, and cleanup across all stories.

- [ ] T084 [P] Add developer notes for V2 environment variables and Hermes backend assumptions in `apps/api/.env.example`
- [ ] T085 [P] Update feature quickstart with final command outputs and known manual-provider caveats in `specs/001-terminal-sdd-coordinator-v2/quickstart.md`
- [ ] T086 [P] Add stable error code documentation for V2 CLI/API failures in `specs/001-terminal-sdd-coordinator-v2/contracts/api.md`
- [ ] T087 Review all V2 logs/status/report outputs for secret redaction in `apps/api/src/services/coordinator-v2/coordinator-v2-logs.ts`
- [ ] T088 Run `pnpm --filter @agent-im/shared typecheck` and fix shared contract issues in `packages/shared/src/types.ts`
- [ ] T089 Run `pnpm --filter api typecheck` and fix API/CLI type issues in `apps/api/src/`
- [ ] T090 Run `pnpm --filter api test` and fix V2 or regression failures in `apps/api/tests/`
- [ ] T091 Run `pnpm --filter web test` and fix event type compatibility failures in `apps/web/`
- [ ] T092 Run `pnpm typecheck` and fix monorepo type issues in affected packages
- [ ] T093 Perform manual Qwen provider health check with `DASHSCOPE_API_KEY` and record non-secret evidence in `specs/001-terminal-sdd-coordinator-v2/quickstart.md`
- [ ] T094 Perform manual DeepSeek provider health check with `DEEPSEEK_API_KEY` and record non-secret evidence in `specs/001-terminal-sdd-coordinator-v2/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 Setup**: No dependencies.
- **Phase 2 Foundational**: Depends on Phase 1 and blocks all user stories.
- **Phase 3 US1**: Depends on Phase 2 and is the MVP.
- **Phase 4 US2**: Depends on Phase 2; can start after core US1 contracts exist, but final report CLI benefits from US1 CLI foundations.
- **Phase 5 US3**: Depends on Phase 2; can run in parallel with US2 after US1 status/log foundations exist.
- **Phase 6 US4**: Depends on Phase 2 and cancellation-capable backend primitives.
- **Phase 7 US5**: Depends on Phase 2 provider-policy foundation; can run parallel with US4.
- **Phase 8 US6**: Depends on V2 foundational changes and should be run after each story checkpoint as regression coverage.
- **Phase 9 Polish**: Depends on selected story phases being complete.

### User Story Dependencies

- **US1 (P1)**: MVP, no dependency on other user stories after foundation.
- **US2 (P1)**: Depends on foundation and reuses US1 status/log/report CLI infrastructure.
- **US3 (P1)**: Depends on foundation and reuses US1 status/log/gate visibility.
- **US4 (P2)**: Depends on backend task state and cancellation primitives from foundation.
- **US5 (P2)**: Depends on provider-policy foundation; independent of Hermes backend completion.
- **US6 (P2)**: Regression story; validates isolation after V2 changes.

### Within Each User Story

- Tests first; verify they fail before implementation.
- Shared contracts before repository/service usage.
- Prisma schema/migration before repository persistence.
- Backend abstractions before orchestration service.
- Services before API handlers.
- API handlers before CLI rendering.
- Logs/events after state persistence changes.

---

## Parallel Opportunities

- T004 and T005 can run in parallel.
- T006, T007, and T008 can run together before API usage.
- T011, T012, T013, T016, and T017 can be drafted in parallel after schema contracts are clear.
- Test tasks within each user story marked `[P]` can run in parallel.
- US5 provider health work can proceed in parallel with US4 cancellation after Phase 2.
- US6 regression tests can be added in parallel once V2 contracts and route prefixes are stable.

## Parallel Example: User Story 1

```text
Task: "T021 Add shared contract tests for V2 DTOs and events in apps/api/tests/coordinator-v2-contracts.test.ts"
Task: "T022 Add API integration tests for create/status/logs mock run flow in apps/api/tests/coordinator-v2.test.ts"
Task: "T023 Add CLI tests for v2:run, v2:status, and v2:logs JSON output in apps/api/tests/coordinator-v2-cli.test.ts"
Task: "T024 Add repository persistence tests for run/doc/task/log records in apps/api/tests/coordinator-v2-repo.test.ts"
```

## Parallel Example: User Story 2

```text
Task: "T032 Add backend contract tests for parent/worker task creation and status mapping in apps/api/tests/coordinator-v2-backend.test.ts"
Task: "T033 Add service tests for parallel independent Worker dispatch in apps/api/tests/coordinator-v2.test.ts"
Task: "T034 Add service tests preventing Worker-to-Worker recursive dispatch in apps/api/tests/coordinator-v2.test.ts"
Task: "T035 Add service tests requiring validation tasks to use a separate Worker identity in apps/api/tests/coordinator-v2.test.ts"
Task: "T036 Add final report synthesis tests that reject raw Worker-output concatenation in apps/api/tests/coordinator-v2.test.ts"
```

## Parallel Example: User Story 5

```text
Task: "T064 Add provider list and health API tests for mock, qwen, and deepseek in apps/api/tests/coordinator-v2-provider.test.ts"
Task: "T065 Add missing-key redaction tests for Qwen and DeepSeek in apps/api/tests/coordinator-v2-provider.test.ts"
Task: "T066 Add explicit fallback disabled/enabled tests in apps/api/tests/coordinator-v2-provider.test.ts"
Task: "T067 Add CLI tests for v2:providers and v2:provider-health in apps/api/tests/coordinator-v2-cli.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 setup.
2. Complete Phase 2 foundation.
3. Complete Phase 3 US1.
4. Validate `pnpm v2:run`, `pnpm v2:status`, and `pnpm v2:logs` with mock backend/provider.
5. Stop and review state persistence, logs, and terminal output before adding more orchestration behavior.

### Incremental Delivery

1. US1 delivers terminal-created durable runs and inspection.
2. US2 adds real Coordinator/Worker fan-out, backend mapping, and final synthesis.
3. US3 adds failure/conflict/human-gate recovery.
4. US4 adds cancellation.
5. US5 adds provider health and explicit fallback.
6. US6 continuously verifies existing behavior remains intact.

### Parallel Team Strategy

1. One developer owns shared contracts/schema/repository.
2. One developer owns backend abstraction/mock/Hermes adapter.
3. One developer owns CLI/API command surfaces.
4. One developer owns orchestration service and state transitions.
5. One developer owns regression/provider/security tests.

## Format Validation

- All tasks use `- [ ] T###` checklist format.
- All user-story tasks include `[US#]` labels.
- All parallelizable tasks include `[P]`.
- Every implementation task names an exact file path.
