# Tasks: Terminal-First SDD Coordinator Execution V2

**Input**: Design documents from `specs/001-terminal-sdd-coordinator-v2/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Required by the feature specification and constitution. Behavioral, provider, orchestration, permission, observability, and regression changes must include automated tests with mock provider/backend as the default path. Qwen and DeepSeek remain manual acceptance paths.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

**Commit Policy**: After each phase checkpoint is completed and verified, create one git commit for that phase using a Chinese commit message. Commit only files changed for that phase and do not include unrelated local changes such as pre-existing `.gitignore` edits.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Prepare package scripts, directories, and test fixtures required by all V2 stories.

- [X] T001 Create V2 source directories in `apps/api/src/domains/coordinator-v2/`, `apps/api/src/cli/`, and `apps/api/src/services/coordinator-v2/`
- [X] T002 Add root `v2:run`, `v2:continue`, `v2:status`, `v2:logs`, `v2:answer`, `v2:cancel`, `v2:report`, `v2:providers`, and `v2:provider-health` scripts in `package.json`
- [X] T003 Add matching API package CLI scripts that call `tsx src/cli/coordinator-v2.ts` in `apps/api/package.json`
- [X] T004 [P] Create mock V2 test fixture helpers in `apps/api/tests/helpers/coordinatorV2Harness.ts`
- [X] T005 [P] Create V2 contract test fixture data in `apps/api/tests/fixtures/coordinator-v2.ts`

**Phase Commit**: After T001-T005 pass basic validation, commit with a Chinese message such as `准备 V2 执行底座目录和脚本`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared contracts, persistence, backend interface, provider invoke policy, artifact paths, timeout handling, and route registration that all user stories depend on.

**CRITICAL**: No user story work can begin until this phase is complete.

- [ ] T006 Define V2 enums, DTOs, request/response contracts, run message contracts, provider usage contracts, artifact path fields, timeout fields, and error contracts in `packages/shared/src/types.ts`
- [ ] T007 Define read-only V2 Socket.IO event payloads in `packages/shared/src/events.ts`
- [ ] T008 Export V2 shared contracts from `packages/shared/src/index.ts`
- [ ] T009 Add Prisma models for `CoordinatorRunV2`, `RunMessageV2`, `SddDocument`, `WorkerTaskV2`, `HumanGateV2`, `HermesBackendTaskMapping`, and `RunLogV2` in `apps/api/prisma/schema.prisma`
- [ ] T010 Create Prisma migration for V2 tables and indexes in `apps/api/prisma/migrations/20260526000000_add_coordinator_v2/migration.sql`
- [ ] T011 Implement V2 repository CRUD, run message persistence, and DTO mappers in `apps/api/src/services/coordinator-v2/coordinator-v2-repo.ts` and `apps/api/src/services/coordinator-v2/coordinator-v2-messages.ts`
- [ ] T012 Implement V2 structured log redaction and persistence in `apps/api/src/services/coordinator-v2/coordinator-v2-logs.ts`
- [ ] T013 Implement `ExecutionBackend` types and backend registry in `apps/api/src/services/coordinator-v2/execution-backend.ts`
- [ ] T014 Implement deterministic mock execution backend with success, failure, conflict, gate, timeout, cancellation, and backend-unavailable fixtures in `apps/api/src/services/coordinator-v2/mock-execution-backend.ts`
- [ ] T015 Implement Hermes execution backend shell/adapter skeleton, health check, status mapping, and unavailable-error normalization in `apps/api/src/services/coordinator-v2/hermes-execution-backend.ts`
- [ ] T016 Implement SDD document creation/update helpers with durable `contentPath` and final report artifact path metadata in `apps/api/src/services/coordinator-v2/sdd-document-service.ts`
- [ ] T017 Implement provider selection, health lookup, invoke preparation, and explicit fallback policy helpers reusing `agentRuntimeRegistry` in `apps/api/src/services/coordinator-v2/provider-policy.ts`
- [ ] T018 Implement V2 worker provider invocation wrapper using `agentRuntimeRegistry` and redacted provider errors in `apps/api/src/services/coordinator-v2/worker-invoker.ts`
- [ ] T019 Implement V2 timeout calculation and terminal timeout transition helpers in `apps/api/src/services/coordinator-v2/timeout-policy.ts`
- [ ] T020 Implement V2 route validation schemas and error response helpers in `apps/api/src/domains/coordinator-v2/routes.ts`
- [ ] T021 Register V2 API routes in `apps/api/src/index.ts`
- [ ] T022 Add V2 event emission helpers without client control events in `apps/api/src/websocket/index.ts`
- [ ] T023 Update V2 contract docs with interactive `v2:run`, `v2:continue`, CLI required output fields, continuation trigger semantics, and artifact path response fields in `specs/001-terminal-sdd-coordinator-v2/contracts/cli.md`

**Checkpoint**: Shared contracts, database, backend abstraction, provider invoke path, timeout policy, artifact paths, and route skeletons exist and user-story implementation can begin.

**Phase Commit**: After T006-T023 pass type/schema validation, commit with a Chinese message such as `搭建 V2 共享契约和持久化基础`.

---

## Phase 3: User Story 1 - Create and Inspect a CLI-First SDD Run (Priority: P1) MVP

**Goal**: A developer can create a mock V2 run from the terminal and inspect durable status/logs after the command exits.

**Independent Test**: Run `pnpm v2:run --question "..." --backend mock --providers mock`, send one interactive input, exit, then run `pnpm v2:continue <runId> --text "..."`, `pnpm v2:status <runId>`, and `pnpm v2:logs <runId>`; verify run id, stage, conversation messages, document paths, worker list, backend ids, provider summary, fallback state, errors, human gates, final report status, artifact paths, and redacted logs are visible.

### Tests for User Story 1

- [ ] T024 [P] [US1] Add shared contract tests for V2 DTOs and events in `apps/api/tests/coordinator-v2-contracts.test.ts`
- [ ] T025 [P] [US1] Add API integration tests for create/continue/status/logs mock run flow in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T026 [P] [US1] Add CLI tests for interactive `v2:run`, `v2:continue`, `v2:status`, and `v2:logs` JSON output in `apps/api/tests/coordinator-v2-cli.test.ts`
- [ ] T027 [P] [US1] Add CLI required-field assertion tests for run id, stage, SDD paths, Worker task ids, Hermes/backend task ids, task states, provider usage, fallback state, errors, blocked/conflict/gate state, final report path, and artifact paths in `apps/api/tests/coordinator-v2-cli.test.ts`
- [ ] T028 [P] [US1] Add repository persistence tests for run/message/doc/task/log records and document path fields in `apps/api/tests/coordinator-v2-repo.test.ts`

### Implementation for User Story 1

- [ ] T029 [US1] Implement `createCoordinatorRunV2`, `continueCoordinatorRunV2`, `getCoordinatorRunV2Status`, and `listCoordinatorRunV2Logs` in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T030 [US1] Implement initial Coordinator drafting/planning mock workflow that creates spec, plan, tasks, document paths, and initial worker records in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T031 [US1] Implement create/continue/status/logs API handlers in `apps/api/src/domains/coordinator-v2/routes.ts`
- [ ] T032 [US1] Implement CLI argument parsing, default interactive session loop, `/exit` handling, and output rendering for `run`, `continue`, `status`, and `logs` in `apps/api/src/cli/coordinator-v2.ts`
- [ ] T033 [US1] Add readable terminal formatting helpers for required status fields in `apps/api/src/cli/coordinator-v2.ts`
- [ ] T034 [US1] Add readable terminal formatting helpers for required logs fields and redacted errors in `apps/api/src/cli/coordinator-v2.ts`
- [ ] T035 [US1] Emit and persist structured logs for run creation, document generation, backend parent mapping, provider selection, and status sync in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T036 [US1] Add V2 route registration and auth handling tests for local/API access in `apps/api/tests/coordinator-v2.test.ts`

**Checkpoint**: User Story 1 is independently functional as the MVP interactive terminal-first run/continue/status/log loop with every required CLI field asserted.

**Phase Commit**: After T024-T036 pass US1 tests, commit with a Chinese message such as `实现 V2 终端创建和状态日志查看`.

---

## Phase 4: User Story 2 - Coordinate Flat Parallel Worker Execution (Priority: P1)

**Goal**: Coordinator generates SDD tasks, invokes Workers through the selected provider path, dispatches independent Worker tasks through the backend in parallel, handles backend unavailability, tracks timeouts, and synthesizes a final report rather than forwarding raw Worker output.

**Independent Test**: Create a mock run with at least three independent tasks; verify multiple tasks queue/run concurrently, Worker invoke uses `agentRuntimeRegistry`, validation uses a separate Worker, Hermes/mock backend ids map to tasks, backend unavailability forces `BLOCKED` or `FAILED`, timeouts become `TIMED_OUT`, and final report/artifact paths are persisted and rendered.

### Tests for User Story 2

- [ ] T037 [P] [US2] Add backend contract tests for parent/worker task creation and status mapping in `apps/api/tests/coordinator-v2-backend.test.ts`
- [ ] T038 [P] [US2] Add Hermes-unavailable tests that force `BLOCKED` or `FAILED` without silent success in `apps/api/tests/coordinator-v2-backend.test.ts`
- [ ] T039 [P] [US2] Add service tests for parallel independent Worker dispatch in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T040 [P] [US2] Add service tests for V2 Worker provider invocation through `agentRuntimeRegistry` in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T041 [P] [US2] Add service tests preventing Worker-to-Worker recursive dispatch in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T042 [P] [US2] Add service tests requiring validation tasks to use a separate Worker identity in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T043 [P] [US2] Add timeout transition tests for backend and local Worker task timeouts in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T044 [P] [US2] Add final report synthesis tests that reject raw Worker-output concatenation in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T045 [P] [US2] Add final report and artifact path persistence tests in `apps/api/tests/coordinator-v2-repo.test.ts`

### Implementation for User Story 2

- [ ] T046 [US2] Implement Coordinator task planning and dependency extraction for mock SDD tasks in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T047 [US2] Implement Worker task provider invoke flow using `worker-invoker.ts` in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T048 [US2] Implement parallel Worker dispatch orchestration and backend mapping persistence in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T049 [US2] Implement backend sync-to-worker-state projection in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T050 [US2] Implement Hermes unavailable and backend call failure conversion to run `BLOCKED` or `FAILED` with visible logs in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T051 [US2] Implement timeout detection and `TIMED_OUT` transitions for runs and Worker tasks in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T052 [US2] Implement flat Coordinator + Workers validation rules in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T053 [US2] Implement validation-worker assignment guard and override logging in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T054 [US2] Implement Coordinator review and synthesized final report generation in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T055 [US2] Persist final report `contentPath`, artifact path metadata, and generated output paths in `apps/api/src/services/coordinator-v2/sdd-document-service.ts`
- [ ] T056 [US2] Implement report API handler for completed runs in `apps/api/src/domains/coordinator-v2/routes.ts`
- [ ] T057 [US2] Implement `pnpm v2:report` CLI rendering for final report, artifact paths, worker summaries, provider usage, and residual risks in `apps/api/src/cli/coordinator-v2.ts`

**Checkpoint**: User Story 2 is independently functional with mock parallel workers, provider-backed Worker invocation, forced backend failure visibility, timeout transitions, and synthesized final reports with artifact paths.

**Phase Commit**: After T037-T057 pass US2 tests, commit with a Chinese message such as `实现 V2 并行 Worker 执行和报告合成`.

---

## Phase 5: User Story 3 - Handle Partial Failure, Conflicts, and Human Gates (Priority: P1)

**Goal**: Runs explicitly expose partial failures, conflicts, and human gates; terminal answers persist and trigger a defined continuation path without duplicating completed work.

**Independent Test**: Use mock fixtures for one Worker failure, one conflict, and one missing-info gate; verify `PARTIAL`, `CONFLICTED`/gate, answer continuation, and no duplicate completed Worker tasks. Continuation is triggered synchronously by the answer service by enqueueing/resuming the next Coordinator action; future webhook/polling can reuse the same continuation method.

### Tests for User Story 3

- [ ] T058 [P] [US3] Add partial failure lifecycle tests in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T059 [P] [US3] Add conflict detection and HumanGateV2 creation tests in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T060 [P] [US3] Add human gate answer and continuation API tests in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T061 [P] [US3] Add continuation trigger tests proving `v2:answer` and `v2:continue` resume or queue the next Coordinator action in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T062 [P] [US3] Add CLI tests for `v2:answer` and blocked/conflicted status output in `apps/api/tests/coordinator-v2-cli.test.ts`
- [ ] T063 [P] [US3] Add redaction tests for gate/provider/backend errors in `apps/api/tests/coordinator-v2.test.ts`

### Implementation for User Story 3

- [ ] T064 [US3] Implement partial failure review transition and successful-result preservation in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T065 [US3] Implement conflict detection, conflict summary persistence, and gate creation in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T066 [US3] Implement `HumanGateV2` open/answer/cancel validation in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T067 [US3] Implement explicit continuation trigger after human gate answer in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T068 [US3] Implement continuation after human gate answer without duplicating completed Worker tasks in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T069 [US3] Implement answer-gate API handler in `apps/api/src/domains/coordinator-v2/routes.ts`
- [ ] T070 [US3] Implement `pnpm v2:answer` CLI command and gate rendering in `apps/api/src/cli/coordinator-v2.ts`
- [ ] T071 [US3] Emit V2 gate, continuation, and log events for open/answered/conflicted states in `apps/api/src/websocket/index.ts`

**Checkpoint**: User Story 3 is independently functional for partial failure, conflict, human gate, and explicit continuation scenarios.

**Phase Commit**: After T058-T071 pass US3 tests, commit with a Chinese message such as `实现 V2 人工闸口和冲突续跑`.

---

## Phase 6: User Story 4 - Cancel and Recover Long-Running Work (Priority: P2)

**Goal**: A terminal user can cancel an active run and inspect canceled/partial artifacts afterward.

**Independent Test**: Create a mock long-running run, cancel it, confirm unfinished tasks are canceled or terminal, backend cancellation attempts are logged, timed-out tasks stay distinguishable from canceled tasks, and report output identifies completed vs canceled work.

### Tests for User Story 4

- [ ] T072 [P] [US4] Add cancellation service tests for queued/running Worker tasks in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T073 [P] [US4] Add backend cancellation attempt tests in `apps/api/tests/coordinator-v2-backend.test.ts`
- [ ] T074 [P] [US4] Add cancel-vs-timeout reporting tests in `apps/api/tests/coordinator-v2.test.ts`
- [ ] T075 [P] [US4] Add CLI tests for `v2:cancel` and canceled report output in `apps/api/tests/coordinator-v2-cli.test.ts`

### Implementation for User Story 4

- [ ] T076 [US4] Implement `cancelCoordinatorRunV2` service logic and terminal state transitions in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T077 [US4] Implement best-effort backend cancellation loop and cancellation logs in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T078 [US4] Preserve completed outputs, timed-out task reasons, and canceled task reasons in cancellation reports in `apps/api/src/services/coordinator-v2/coordinator-v2-service.ts`
- [ ] T079 [US4] Implement cancel API handler in `apps/api/src/domains/coordinator-v2/routes.ts`
- [ ] T080 [US4] Implement `pnpm v2:cancel` CLI command and canceled/partial report rendering in `apps/api/src/cli/coordinator-v2.ts`

**Checkpoint**: User Story 4 is independently functional for terminal cancellation and recovery reporting.

**Phase Commit**: After T072-T080 pass US4 tests, commit with a Chinese message such as `实现 V2 运行取消和恢复报告`.

---

## Phase 7: User Story 5 - Validate Provider Availability and Explicit Fallback (Priority: P2)

**Goal**: Developers can list providers, check Qwen/DeepSeek health, invoke Workers through Mock/Qwen/DeepSeek where configured, and observe explicit fallback or blocked failures without secret leakage.

**Independent Test**: Run provider list/health commands with missing and valid env vars; verify non-secret errors, manual Qwen/DeepSeek availability, Worker invoke path compatibility, and explicit fallback visibility.

### Tests for User Story 5

- [ ] T081 [P] [US5] Add provider list and health API tests for mock, qwen, and deepseek in `apps/api/tests/coordinator-v2-provider.test.ts`
- [ ] T082 [P] [US5] Add missing-key redaction tests for Qwen and DeepSeek in `apps/api/tests/coordinator-v2-provider.test.ts`
- [ ] T083 [P] [US5] Add explicit fallback disabled/enabled tests in `apps/api/tests/coordinator-v2-provider.test.ts`
- [ ] T084 [P] [US5] Add Worker invoke provider-selection tests for mock, qwen, and deepseek adapters in `apps/api/tests/coordinator-v2-provider.test.ts`
- [ ] T085 [P] [US5] Add CLI tests for `v2:providers` and `v2:provider-health` in `apps/api/tests/coordinator-v2-cli.test.ts`

### Implementation for User Story 5

- [ ] T086 [US5] Implement provider listing DTOs using existing `agentRuntimeRegistry` in `apps/api/src/services/coordinator-v2/provider-policy.ts`
- [ ] T087 [US5] Implement Qwen and DeepSeek provider health response mapping with redacted unavailable reasons in `apps/api/src/services/coordinator-v2/provider-policy.ts`
- [ ] T088 [US5] Enforce V2 explicit fallback policy during run and task provider selection in `apps/api/src/services/coordinator-v2/provider-policy.ts`
- [ ] T089 [US5] Persist provider usage and fallback events in `RunLogV2` through `apps/api/src/services/coordinator-v2/coordinator-v2-logs.ts`
- [ ] T090 [US5] Implement providers and provider-health API handlers in `apps/api/src/domains/coordinator-v2/routes.ts`
- [ ] T091 [US5] Implement `pnpm v2:providers` and `pnpm v2:provider-health` CLI commands in `apps/api/src/cli/coordinator-v2.ts`
- [ ] T092 [US5] Document manual Qwen/DeepSeek health and invoke acceptance evidence fields in `specs/001-terminal-sdd-coordinator-v2/quickstart.md`

**Checkpoint**: User Story 5 is independently functional for provider health, Worker invoke selection, and explicit fallback observability.

**Phase Commit**: After T081-T092 pass US5 tests, commit with a Chinese message such as `实现 V2 Provider 健康检查和显式回退`.

---

## Phase 8: User Story 6 - Preserve Existing Collaboration Behavior (Priority: P2)

**Goal**: Existing IM, @mention, A2A, provider runtime, old collaboration, workroom, workspace, and WebSocket behavior remains unchanged while V2 exists separately.

**Independent Test**: Run existing regression tests and smoke flows after V2 contracts/entities/routes are present.

### Tests for User Story 6

- [ ] T093 [P] [US6] Add regression assertions that legacy collaboration API routes still return unchanged shapes in `apps/api/tests/coordinator-v2-regression.test.ts`
- [ ] T094 [P] [US6] Add regression assertions that @mention and A2A dispatch states are unchanged in `apps/api/tests/coordinator-v2-regression.test.ts`
- [ ] T095 [P] [US6] Add regression assertions that provider runtime mock fallback metrics remain isolated from V2 fallback policy in `apps/api/tests/coordinator-v2-regression.test.ts`
- [ ] T096 [P] [US6] Add WebSocket type compatibility tests for legacy events plus V2 read-only events in `apps/api/tests/coordinator-v2-regression.test.ts`

### Implementation for User Story 6

- [ ] T097 [US6] Keep V2 routes under `/api/coordinator-v2` without modifying existing collaboration route behavior in `apps/api/src/index.ts`
- [ ] T098 [US6] Ensure V2 Prisma relations do not add required fields to existing `User`, `Thread`, `AgentInvocation`, or `CollaborationRun` write paths in `apps/api/prisma/schema.prisma`
- [ ] T099 [US6] Ensure V2 event additions do not require existing web clients to handle new events in `packages/shared/src/events.ts`
- [ ] T100 [US6] Update `apps/web/src/services/socket.ts` only if TypeScript requires compatibility with added read-only V2 events
- [ ] T101 [US6] Run and record legacy regression commands from `quickstart.md` in `specs/001-terminal-sdd-coordinator-v2/quickstart.md`

**Checkpoint**: User Story 6 proves V2 is isolated from existing collaboration behavior.

**Phase Commit**: After T093-T101 pass regression tests, commit with a Chinese message such as `验证 V2 不破坏既有协作能力`.

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: Final validation, documentation, hardening, and cleanup across all stories.

- [ ] T102 [P] Add developer notes for V2 environment variables and Hermes backend assumptions in `apps/api/.env.example`
- [ ] T103 [P] Update feature quickstart with final command outputs and known manual-provider caveats in `specs/001-terminal-sdd-coordinator-v2/quickstart.md`
- [ ] T104 [P] Add stable error code documentation for V2 CLI/API failures in `specs/001-terminal-sdd-coordinator-v2/contracts/api.md`
- [ ] T105 [P] Add CLI output field checklist documentation for status/logs/report commands in `specs/001-terminal-sdd-coordinator-v2/contracts/cli.md`
- [ ] T106 Review all V2 logs/status/report outputs for secret redaction in `apps/api/src/services/coordinator-v2/coordinator-v2-logs.ts`
- [ ] T107 Run `pnpm --filter @agent-im/shared typecheck` and fix shared contract issues in `packages/shared/src/types.ts`
- [ ] T108 Run `pnpm --filter api typecheck` and fix API/CLI type issues in `apps/api/src/`
- [ ] T109 Run `pnpm --filter api test` and fix V2 or regression failures in `apps/api/tests/`
- [ ] T110 Run `pnpm --filter web test` and fix event type compatibility failures in `apps/web/`
- [ ] T111 Run `pnpm typecheck` and fix monorepo type issues in affected packages
- [ ] T112 Perform manual Qwen provider health and invoke check with `DASHSCOPE_API_KEY` and record non-secret evidence in `specs/001-terminal-sdd-coordinator-v2/quickstart.md`
- [ ] T113 Perform manual DeepSeek provider health and invoke check with `DEEPSEEK_API_KEY` and record non-secret evidence in `specs/001-terminal-sdd-coordinator-v2/quickstart.md`

**Phase Commit**: After T102-T113 finish final validation and documentation, commit with a Chinese message such as `完善 V2 验证文档和收尾检查`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 Setup**: No dependencies.
- **Phase 2 Foundational**: Depends on Phase 1 and blocks all user stories.
- **Phase 3 US1**: Depends on Phase 2 and is the MVP.
- **Phase 4 US2**: Depends on Phase 2; can start after core US1 contracts exist, but final report CLI benefits from US1 CLI foundations.
- **Phase 5 US3**: Depends on Phase 2; can run in parallel with US2 after US1 status/log foundations exist.
- **Phase 6 US4**: Depends on Phase 2 and cancellation-capable backend primitives.
- **Phase 7 US5**: Depends on Phase 2 provider-policy and worker-invoker foundation; can run parallel with US4.
- **Phase 8 US6**: Depends on V2 foundational changes and should be run after each story checkpoint as regression coverage.
- **Phase 9 Polish**: Depends on selected story phases being complete.

### User Story Dependencies

- **US1 (P1)**: MVP, no dependency on other user stories after foundation.
- **US2 (P1)**: Depends on foundation and reuses US1 status/log/report CLI infrastructure.
- **US3 (P1)**: Depends on foundation and reuses US1 status/log/gate visibility.
- **US4 (P2)**: Depends on backend task state, timeout policy, and cancellation primitives from foundation.
- **US5 (P2)**: Depends on provider-policy and worker-invoker foundation; independent of Hermes backend completion.
- **US6 (P2)**: Regression story; validates isolation after V2 changes.

### Within Each User Story

- Tests first; verify they fail before implementation.
- Shared contracts before repository/service usage.
- Prisma schema/migration before repository persistence.
- Backend abstractions before orchestration service.
- Provider policy and worker invoker before Worker execution.
- Timeout policy before backend state projection is considered complete.
- Services before API handlers.
- API handlers before CLI rendering.
- Logs/events after state persistence changes.
- Create a Chinese git commit after each phase checkpoint, including only files changed for that phase.

---

## Parallel Opportunities

- T004 and T005 can run in parallel.
- T006, T007, and T008 can run together before API usage.
- T011, T012, T013, T016, T017, T018, and T019 can be drafted in parallel after schema contracts are clear.
- Test tasks within each user story marked `[P]` can run in parallel.
- US5 provider health work can proceed in parallel with US4 cancellation after Phase 2.
- US6 regression tests can be added in parallel once V2 contracts and route prefixes are stable.

## Parallel Example: User Story 1

```text
Task: "T024 Add shared contract tests for V2 DTOs and events in apps/api/tests/coordinator-v2-contracts.test.ts"
Task: "T025 Add API integration tests for create/status/logs mock run flow in apps/api/tests/coordinator-v2.test.ts"
Task: "T026 Add CLI tests for v2:run, v2:status, and v2:logs JSON output in apps/api/tests/coordinator-v2-cli.test.ts"
Task: "T027 Add CLI required-field assertion tests in apps/api/tests/coordinator-v2-cli.test.ts"
Task: "T028 Add repository persistence tests for run/doc/task/log records and document path fields in apps/api/tests/coordinator-v2-repo.test.ts"
```

## Parallel Example: User Story 2

```text
Task: "T037 Add backend contract tests for parent/worker task creation and status mapping in apps/api/tests/coordinator-v2-backend.test.ts"
Task: "T038 Add Hermes-unavailable tests that force BLOCKED or FAILED without silent success in apps/api/tests/coordinator-v2-backend.test.ts"
Task: "T039 Add service tests for parallel independent Worker dispatch in apps/api/tests/coordinator-v2.test.ts"
Task: "T040 Add service tests for V2 Worker provider invocation through agentRuntimeRegistry in apps/api/tests/coordinator-v2.test.ts"
Task: "T043 Add timeout transition tests for backend and local Worker task timeouts in apps/api/tests/coordinator-v2.test.ts"
Task: "T045 Add final report and artifact path persistence tests in apps/api/tests/coordinator-v2-repo.test.ts"
```

## Parallel Example: User Story 5

```text
Task: "T081 Add provider list and health API tests for mock, qwen, and deepseek in apps/api/tests/coordinator-v2-provider.test.ts"
Task: "T082 Add missing-key redaction tests for Qwen and DeepSeek in apps/api/tests/coordinator-v2-provider.test.ts"
Task: "T083 Add explicit fallback disabled/enabled tests in apps/api/tests/coordinator-v2-provider.test.ts"
Task: "T084 Add Worker invoke provider-selection tests for mock, qwen, and deepseek adapters in apps/api/tests/coordinator-v2-provider.test.ts"
Task: "T085 Add CLI tests for v2:providers and v2:provider-health in apps/api/tests/coordinator-v2-cli.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 setup.
2. Complete Phase 2 foundation.
3. Complete Phase 3 US1.
4. Validate `pnpm v2:run`, `pnpm v2:status`, and `pnpm v2:logs` with mock backend/provider and required CLI field assertions.
5. Stop and review state persistence, logs, artifact paths, and terminal output before adding more orchestration behavior.
6. Commit the MVP phase with a Chinese commit message before starting US2.

### Incremental Delivery

1. US1 delivers terminal-created durable runs and inspection.
2. US2 adds real Coordinator/Worker fan-out, Worker provider invocation, backend mapping, timeout handling, backend failure visibility, and final synthesis.
3. US3 adds failure/conflict/human-gate recovery with explicit continuation.
4. US4 adds cancellation.
5. US5 adds provider health, Worker invoke acceptance, and explicit fallback.
6. US6 continuously verifies existing behavior remains intact.
7. Commit after each completed phase using the phase-specific Chinese commit guidance above.

### Parallel Team Strategy

1. One developer owns shared contracts/schema/repository.
2. One developer owns backend abstraction/mock/Hermes adapter and timeout policy.
3. One developer owns CLI/API command surfaces and output field assertions.
4. One developer owns orchestration service, Worker invoke, continuation, and state transitions.
5. One developer owns regression/provider/security tests.

## Format Validation

- All tasks use `- [ ] T###` checklist format.
- All user-story tasks include `[US#]` labels.
- All parallelizable tasks include `[P]`.
- Every implementation task names an exact file path.
- Each phase includes a Chinese commit checkpoint.
