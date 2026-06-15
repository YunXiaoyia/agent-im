# Implementation Plan: Terminal-First SDD Coordinator Execution V2

**Branch**: `001-terminal-sdd-coordinator-v2` | **Date**: 2026-05-26 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/001-terminal-sdd-coordinator-v2/spec.md`

## Summary

Build a new V2 execution foundation beside the existing `CollaborationRun` flow. The first phase is terminal-first: `pnpm v2:run` creates a durable `CoordinatorRunV2` and enters an interactive terminal session by default, while `pnpm v2:continue <runId>` resumes or appends input to the same run later. CLI commands also observe, answer gates, cancel, and report on runs. The Coordinator generates SDD spec/plan/tasks, dispatches flat parallel Worker tasks through an `ExecutionBackend`, syncs Hermes-style task state into agent-im, opens `HumanGateV2` for missing decisions, and synthesizes final reports. Existing IM, @mention, A2A, workroom, workspace, provider runtime, and legacy collaboration behavior remain unchanged.

The technical approach is to add shared V2 contracts in `packages/shared`, Prisma-backed V2 entities in `apps/api/prisma`, API services and routes in `apps/api/src`, a small API-backed CLI entrypoint in `apps/api/src/cli`, and mock-first tests. Hermes Kanban is represented behind an `ExecutionBackend` adapter; mock backend/provider paths are the default automated route, while Qwen and DeepSeek health/invoke are manual acceptance paths using existing OpenAI-compatible provider runtime adapters.

## Technical Context

**Language/Version**: TypeScript 5.4, Node.js 20-compatible runtime, pnpm 9.15.9.

**Primary Dependencies**: Fastify, Socket.IO, Prisma, SQLite, Zod, Vitest, Playwright, existing `@agent-im/shared` package, existing provider runtime registry with mock, Qwen, and DeepSeek OpenAI-compatible adapters.

**Storage**: SQLite via Prisma migrations for V2 run/task/gate/log/backend mapping records. SDD document content is persisted in database fields plus stable artifact/file metadata where generated files are needed for terminal output.

**Testing**: Vitest for API/service/shared contracts, existing package scripts (`pnpm --filter api test`, `pnpm --filter api typecheck`, `pnpm --filter @agent-im/shared typecheck`, root `pnpm typecheck`), and existing regression tests for IM, @mention, A2A, old collaboration, provider runtime, and workspace behavior. Real Qwen/DeepSeek checks are manual and not part of default CI.

**Target Platform**: Local developer terminal plus existing Fastify API server. Web/IM display is a future thin viewer over the same persisted state, not the first-phase control surface.

**Project Type**: Existing pnpm monorepo web application with API, web, shared contracts, and e2e packages.

**Performance Goals**: Mock V2 run creation should return a run id and initial interactive prompt/status within 5 seconds; `v2:continue` should append input and return the next action within 5 seconds in mock mode; cancellation should mark unfinished work terminal within 10 seconds in mock tests; status/log/report commands should be bounded by persisted state reads plus a single backend sync attempt.

**Constraints**: Preserve mock provider as default test path; no real provider calls in automated tests; fallback disabled unless explicitly allowed; no secret values in logs/status/errors; V2 must not alter legacy collaboration state machines; Hermes backend failures must become visible `BLOCKED` or `FAILED` outcomes.

**Scale/Scope**: First phase targets one local operator per run, dozens of Worker tasks per run, one Hermes-style backend adapter, no complex Web UI, no recursive Worker dispatch, no multi-tenant public deployment semantics beyond existing auth/authorization boundaries.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Conversation slice: PASS. The primary journey is terminal user -> Coordinator -> SDD documents -> parallel Workers -> human gates/failures -> final terminal report. Participants, artifacts, state updates, and visible outcomes are specified.
- Typed contracts: PASS. V2 shared types, CLI payloads, API payloads, event payloads, provider capability records, backend status mapping, and Prisma entities are planned in `packages/shared`, `apps/api`, and `contracts/`.
- Quality gates: PASS. Mock-first unit/integration tests cover lifecycle, backend mapping, provider errors, fallback visibility, partial failure, gates, cancellation, and old-flow regressions. Manual Qwen/DeepSeek evidence is documented in `quickstart.md`.
- Secure control: PASS. Secrets remain env-only, redacted from logs, fallback requires explicit permission, backend/provider/destructive actions require auth or documented trusted-local controls, and high-risk actions route through `HumanGateV2`.
- Observability: PASS. `RunLogV2`, state transitions, backend ids, provider/fallback metadata, redacted errors, blocked/conflict reasons, gate lifecycle, cancellation attempts, and artifact references are persisted.
- Monorepo fit: PASS. Work stays inside existing `apps/api`, `apps/web`, `packages/shared`, and `e2e` boundaries. No new package or service is required.

Post-design re-check: PASS. `research.md`, `data-model.md`, `contracts/`, and `quickstart.md` preserve the same boundaries and do not introduce a constitution exception.

## Project Structure

### Documentation (this feature)

```text
specs/001-terminal-sdd-coordinator-v2/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── api.md
│   ├── cli.md
│   ├── events.md
│   └── execution-backend.md
└── tasks.md              # Created later by /speckit-tasks
```

### Source Code (repository root)

```text
apps/api/
├── package.json                         # Add v2:* scripts
├── prisma/
│   ├── schema.prisma                    # Add V2 entities and relations
│   └── migrations/
├── src/
│   ├── domains/
│   │   └── coordinator-v2/
│   │       └── routes.ts                # REST control/read API for CLI and future viewers
│   ├── cli/
│   │   └── coordinator-v2.ts            # Terminal command entrypoint
│   ├── services/
│   │   ├── coordinator-v2-service.ts    # Run lifecycle and Coordinator orchestration
│   │   ├── coordinator-v2-repo.ts       # Prisma persistence and DTO mapping
│   │   ├── coordinator-v2-messages.ts   # Interactive run message persistence
│   │   ├── coordinator-v2-logs.ts       # Structured log persistence/redaction
│   │   ├── execution-backend.ts         # Backend interface and mock adapter
│   │   ├── hermes-execution-backend.ts  # Hermes Kanban adapter
│   │   └── sdd-document-service.ts      # Spec/plan/tasks/report artifact handling
│   └── websocket/
│       └── index.ts                     # Add read-only V2 update event emission only
└── tests/
    ├── coordinator-v2.test.ts
    ├── coordinator-v2-cli.test.ts
    ├── coordinator-v2-backend.test.ts
    └── coordinator-v2-regression.test.ts

packages/shared/
└── src/
    ├── types.ts                         # V2 enums, DTOs, command/API contracts
    └── events.ts                        # V2 read-only event payloads

apps/web/
└── src/
    └── services/socket.ts               # Type compatibility only if needed for V2 events

e2e/
└── tests/                               # Existing smoke tests remain; no complex V2 UI in phase one
```

**Structure Decision**: Keep V2 in the API/shared boundary and expose terminal control through API-backed scripts. This avoids a separate service and keeps the source of truth in the same database and provider runtime while preserving existing web/IM behavior.

## Complexity Tracking

No constitution violations are required.
