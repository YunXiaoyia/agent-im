# Research: Terminal-First SDD Coordinator Execution V2

## Decision: Implement V2 beside, not inside, legacy CollaborationRun

**Rationale**: The spec requires old IM, @mention, A2A, workroom, workspace, provider runtime, and `CollaborationRun` behavior to remain stable. Existing `CollaborationRun` already owns PM fan-out/fan-in semantics and thread/workroom integration. V2 needs different lifecycle states, SDD documents, Hermes backend mapping, human gates, and terminal commands, so a separate aggregate avoids risky state-machine overloading.

**Alternatives considered**:

- Extend `CollaborationRun`: rejected because V2 states and Hermes mappings would add incompatible assumptions to existing WebSocket and API consumers.
- Replace `CollaborationRun`: rejected by the explicit backward-compatibility requirement.

## Decision: CLI commands should call the same API/service layer used by future viewers

**Rationale**: The terminal is the first-phase control surface, but state must not live only in terminal logs. An API-backed CLI keeps authorization, persistence, DTO mapping, structured errors, and event emission in one place. It also makes future Web/IM thin viewers reuse the same read models.

**Alternatives considered**:

- Direct database CLI: rejected because it bypasses auth, backend sync, provider runtime, and event/log redaction.
- Pure terminal process state: rejected because run status must survive command exit.

## Decision: Use Prisma entities for V2 source of truth, with backend task state synchronized into local records

**Rationale**: agent-im already uses Prisma/SQLite for durable conversation and collaboration state. V2 needs durable run, document, worker task, human gate, backend mapping, provider selection, and structured log records. Hermes or mock backend status is authoritative for backend execution, but agent-im should persist snapshots and mapping so status/report commands can explain what happened even when backend calls fail later.

**Alternatives considered**:

- Store only Hermes task ids: rejected because SDD documents, provider decisions, human gates, and local terminal status need first-class records.
- Store only agent-im state: rejected because Hermes task ids and backend state are required for long-task traceability.

## Decision: Model Hermes behind an ExecutionBackend abstraction with mock backend as default test adapter

**Rationale**: The spec calls for a Hermes Kanban / hermes-agent-team style queue but requires stable mock tests. `ExecutionBackend` lets services create parent tasks, create worker tasks, sync status, read logs/results, cancel, and continue without tying tests to Hermes availability. The Hermes adapter can be manually validated and later hardened without changing the V2 service contract.

**Alternatives considered**:

- Call Hermes directly from orchestration service: rejected because it makes automated tests brittle and spreads backend state mapping across the codebase.
- Build a new queue inside agent-im first: rejected because the user specifically wants Hermes Kanban style execution and task ids.

## Decision: Reuse existing provider runtime registry for Qwen, DeepSeek, and mock

**Rationale**: `apps/api/src/services/agent-runtime.ts` already registers mock plus OpenAI-compatible `qwen` and `deepseek` adapters with `DASHSCOPE_API_KEY` and `DEEPSEEK_API_KEY`. Reusing this registry preserves provider health semantics, secret handling, fallback metrics, and existing provider tests. V2 should add stricter explicit-fallback policy at run/task level instead of introducing a parallel provider layer.

**Alternatives considered**:

- Add V2-specific provider clients: rejected because it duplicates secret handling and would risk diverging from existing provider runtime behavior.
- Use only mock provider in phase one: rejected because manual Qwen/DeepSeek acceptance is required.

## Decision: Fallback defaults to disabled in V2 even if provider runtime supports mock fallback

**Rationale**: The spec requires fallback only when explicitly allowed and visible. Existing provider runtime supports fallback through parameters; V2 must make this policy explicit in run/task records and logs. Missing or failed real-provider credentials should produce clear blocked/failed status unless the run allowed fallback.

**Alternatives considered**:

- Allow provider runtime fallback defaults: rejected because silent fallback would hide provider failures from status/logs.
- Disable fallback globally: rejected because explicit fallback is a required observable behavior.

## Decision: Represent SDD documents as both typed records and stable content/artifact references

**Rationale**: CLI output must show document paths or stable identifiers, while downstream consumers need document type/status/version/provenance. Storing content and metadata in `SddDocument` plus optional file/artifact references keeps terminal report output useful without requiring the file system as the only source of truth.

**Alternatives considered**:

- File-only SDD documents: rejected because database state would be incomplete and hard to query.
- Database-only SDD documents: accepted for tests but insufficient alone when terminal users expect visible paths and artifacts.

## Decision: HumanGateV2 is a first-class continuation record

**Rationale**: Missing information, conflict resolution, permission, budget, and high-risk actions must pause execution and continue after user input. A first-class gate record avoids ad hoc blocked messages and supports terminal answer commands, conflict auditability, and safe continuation without duplicating completed Worker tasks.

**Alternatives considered**:

- Store gates as logs only: rejected because logs are not actionable state.
- Reuse legacy conflict rows: rejected because gates include non-conflict decisions and continuation metadata.

## Decision: Emit V2 events for future thin viewers, but do not build complex Web UI in phase one

**Rationale**: The constitution requires realtime/event contracts for affected boundaries, and future Web/IM viewers should read the same V2 source of truth. However, the feature goal is terminal-first to avoid frontend/WebSocket bugs masking execution-core issues. Events should be typed and read-only for status updates, with minimal or no Web UI changes.

**Alternatives considered**:

- No event contract: rejected by constitution and future viewer requirement.
- Full V2 dashboard now: rejected because it conflicts with terminal-first phase scope.

## Decision: Keep Worker graph flat and validate it in service tests

**Rationale**: The Coordinator pattern requires one Coordinator plus Workers, no recursive Worker dispatch. Enforcing this in task creation and backend adapter calls prevents runaway tree execution and keeps status/report output understandable.

**Alternatives considered**:

- Allow Workers to create child tasks with a depth limit: rejected because the user explicitly requires flat structure.
- Rely only on prompts: rejected because service-level validation is needed for dependable tests.
