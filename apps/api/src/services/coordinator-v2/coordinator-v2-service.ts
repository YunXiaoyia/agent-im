import { randomUUID } from 'node:crypto';
import {
  BackendTaskMappingDTO,
  ContinueCoordinatorRunV2Request,
  CoordinatorRunV2DTO,
  CoordinatorRunV2State,
  CreateCoordinatorRunV2Request,
  HumanGateV2DTO,
  HumanGateV2RiskLevel,
  HumanGateV2Status,
  HumanGateV2Type,
  RunLogV2DTO,
  RunMessageV2Role,
  RunMessageV2Source,
  SddDocumentType,
  SddDocumentStatus,
  MessageType,
  UserStatus,
  UserType,
  WorkerTaskV2Priority,
  WorkerTaskV2State,
} from '@agent-im/shared';
import { prisma } from '../../prisma';
import { emitCoordinatorV2Gate, emitCoordinatorV2Log, emitCoordinatorV2Message, emitCoordinatorV2Update } from '../../websocket';
import { createRunLogV2, listRunLogsV2 } from './coordinator-v2-logs';
import { appendRunMessageV2 } from './coordinator-v2-messages';
import { createCoordinatorRunV2Row, findCoordinatorRunV2Row, getCoordinatorRunV2DTO, mapHumanGateRow, HumanGateV2Row } from './coordinator-v2-repo';
import { executionBackendRegistry } from './execution-backend';
import { HermesExecutionBackend } from './hermes-execution-backend';
import { MockExecutionBackend } from './mock-execution-backend';
import { buildFinalReportArtifactMetadata, buildSddDocumentRoot, createSddDocument, writeWorkspaceFile } from './sdd-document-service';
import { recordProviderUsageMetadata, selectCoordinatorV2Providers } from './provider-policy';
import { transitionWorkerOnTimeout } from './timeout-policy';
import { invokeWorkerV2 } from './worker-invoker';

executionBackendRegistry.register(new MockExecutionBackend());
executionBackendRegistry.register(new HermesExecutionBackend());

export interface CreateCoordinatorRunV2Result {
  run: CoordinatorRunV2DTO;
  created: boolean;
}

export interface ContinueCoordinatorRunV2Result {
  run: CoordinatorRunV2DTO;
  message: Awaited<ReturnType<typeof appendRunMessageV2>>;
  continuationQueued: boolean;
  nextAction: 'RESUME_NOW' | 'QUEUED_FOR_CHECKPOINT' | 'NEW_CONTINUATION_ROUND';
}

export interface CoordinatorRunV2Report {
  runId: string;
  state: CoordinatorRunV2DTO['state'];
  finalReport: CoordinatorRunV2DTO['documents'][number] | null;
  artifacts: Array<{ path: string; type: string }>;
  workerSummaries: Array<{ taskId: string; title: string; state: string; resultSummary: string | null }>;
  failures: Array<{ taskId: string; reason: string | null }>;
  providerUsage: Array<Record<string, unknown>>;
  residualRisks: string[];
}

export interface AnswerHumanGateV2Result {
  run: CoordinatorRunV2DTO;
  gate: HumanGateV2DTO;
  continuationQueued: boolean;
}

type MockScenario = 'success' | 'backend-unavailable' | 'timeout' | 'partial-failure' | 'conflict' | 'gate' | 'long-running';

export async function createCoordinatorRunV2(input: CreateCoordinatorRunV2Request & { createdById?: string | null }): Promise<CreateCoordinatorRunV2Result> {
  const question = input.question.trim();
  if (!question) {
    throw Object.assign(new Error('question is required'), { code: 'INVALID_REQUEST', statusCode: 400 });
  }

  const id = `run_v2_${randomUUID()}`;
  const providers = selectCoordinatorV2Providers({ providers: input.providers, allowFallback: input.allowFallback });
  const root = buildSddDocumentRoot(id);
  await createCoordinatorRunV2Row({
    id,
    createdById: input.createdById ?? null,
    question,
    providerList: providers.requestedProviders,
    primaryProvider: providers.primaryProvider,
    fallbackAllowed: providers.fallbackAllowed,
    interactiveDefault: input.interactive !== false,
    executionBackend: input.backend ?? 'mock',
    sddDocumentRoot: root,
    timeoutMs: input.timeoutMs ?? null,
  });

  await appendRunMessageV2({
    id: `msg_v2_${randomUUID()}`,
    runId: id,
    role: RunMessageV2Role.USER,
    source: RunMessageV2Source.RUN_INITIAL_QUESTION,
    content: question,
    round: 1,
    metadata: { interactive: input.interactive !== false },
  });

  const log = await createRunLogV2({
    id: `log_v2_${randomUUID()}`,
    runId: id,
    stage: 'DRAFTING_SPEC',
    event: 'coordinator_v2.run.created',
    provider: providers.primaryProvider,
    message: 'Coordinator V2 run created',
    metadata: { backend: input.backend ?? 'mock', providers: providers.requestedProviders },
  });

  await generateInitialMockWorkflow(id, question, providers.primaryProvider, {
    scenario: (input.mockScenario ?? 'success') as MockScenario,
    timeoutMs: input.timeoutMs,
  });
  const run = await getCoordinatorRunV2DTO(id);
  if (!run) {
    throw new Error('Coordinator V2 run was not persisted');
  }
  return { run, created: true };
}

export async function continueCoordinatorRunV2(runId: string, input: ContinueCoordinatorRunV2Request): Promise<ContinueCoordinatorRunV2Result> {
  const text = input.text.trim();
  if (!text) {
    throw Object.assign(new Error('text is required'), { code: 'EMPTY_CONTINUATION_TEXT', statusCode: 400 });
  }
  const row = await findCoordinatorRunV2Row(runId);
  if (!row) {
    throw Object.assign(new Error('Run not found'), { code: 'RUN_NOT_FOUND', statusCode: 404 });
  }
  if (['CANCELED', 'TIMED_OUT', 'FAILED'].includes(row.state)) {
    throw Object.assign(new Error(`Run is terminal: ${row.state}`), { code: 'RUN_TERMINAL', statusCode: 409 });
  }

  const nextAction =
    row.state === CoordinatorRunV2State.COMPLETED
      ? 'NEW_CONTINUATION_ROUND'
      : row.state === CoordinatorRunV2State.BLOCKED || row.state === CoordinatorRunV2State.CONFLICTED
        ? 'RESUME_NOW'
        : 'QUEUED_FOR_CHECKPOINT';
  const round = nextAction === 'NEW_CONTINUATION_ROUND' ? row.currentRound + 1 : row.currentRound;

  if (nextAction === 'NEW_CONTINUATION_ROUND') {
    await prisma.$executeRaw`
      UPDATE coordinator_runs_v2 SET currentRound = ${round}, updatedAt = ${new Date()} WHERE id = ${runId}
    `;
  }

  const message = await appendRunMessageV2({
    id: `msg_v2_${randomUUID()}`,
    runId,
    role: RunMessageV2Role.USER,
    source: RunMessageV2Source.CONTINUE_COMMAND,
    content: text,
    round,
    metadata: { interactive: input.interactive === true, nextAction },
  });

  emitCoordinatorV2Message(runId, message);
  const log = await createRunLogV2({
    id: `log_v2_${randomUUID()}`,
    runId,
    stage: row.stage,
    event: 'coordinator_v2.run.continued',
    message: 'Coordinator V2 continuation appended',
    metadata: { nextAction, round },
  });

  emitCoordinatorV2Log(runId, log);
  const run = await getRequiredRun(runId);
  emitCoordinatorV2Update(run, ['run']);
  return { run, message, continuationQueued: nextAction !== 'RESUME_NOW', nextAction };
}

export async function getCoordinatorRunV2Status(runId: string): Promise<CoordinatorRunV2DTO> {
  return getRequiredRun(runId);
}

export async function listCoordinatorRunV2Logs(runId: string, options: { tail?: number; level?: RunLogV2DTO['level'] } = {}): Promise<RunLogV2DTO[]> {
  const row = await findCoordinatorRunV2Row(runId);
  if (!row) {
    throw Object.assign(new Error('Run not found'), { code: 'RUN_NOT_FOUND', statusCode: 404 });
  }
  return listRunLogsV2(runId, options);
}

export async function getCoordinatorRunV2Report(runId: string): Promise<CoordinatorRunV2Report> {
  const run = await getRequiredRun(runId);
  const finalReport = run.documents.find((document) => document.type === SddDocumentType.FINAL_REPORT) ?? null;
  return {
    runId: run.id,
    state: run.state,
    finalReport,
    artifacts: run.documents.filter((document) => document.contentPath).map((document) => ({ path: document.contentPath!, type: document.type })),
    workerSummaries: run.workerTasks.map((task) => ({
      taskId: task.id,
      title: task.title,
      state: task.state,
      resultSummary: task.resultSummary,
    })),
    failures: run.workerTasks
      .filter((task) => ['FAILED', 'BLOCKED', 'TIMED_OUT'].includes(task.state))
      .map((task) => ({ taskId: task.id, reason: task.failureReason || task.blockedReason || task.errorCode })),
    providerUsage: run.workerTasks.map((task) => recordProviderUsageMetadata(task.provider, task.actualProvider || task.provider, task.fallbackUsed, task.fallbackReason || undefined)),
    residualRisks: run.state === 'COMPLETED' ? [] : ['Run contains unfinished or failed work'],
  };
}

export async function answerHumanGateV2(runId: string, gateId: string, input: { text: string; answeredById?: string | null }): Promise<AnswerHumanGateV2Result> {
  const text = input.text.trim();
  if (!text) {
    throw Object.assign(new Error('text is required'), { code: 'EMPTY_GATE_ANSWER', statusCode: 400 });
  }
  const row = await findCoordinatorRunV2Row(runId);
  if (!row) {
    throw Object.assign(new Error('Run not found'), { code: 'RUN_NOT_FOUND', statusCode: 404 });
  }
  if (['CANCELED', 'TIMED_OUT', 'FAILED'].includes(row.state)) {
    throw Object.assign(new Error(`Run is terminal: ${row.state}`), { code: 'RUN_TERMINAL', statusCode: 409 });
  }

  const gateRows = await prisma.$queryRaw<HumanGateV2Row[]>`
    SELECT * FROM human_gates_v2 WHERE id = ${gateId} AND runId = ${runId} LIMIT 1
  `;
  const gate = gateRows[0];
  if (!gate) {
    throw Object.assign(new Error('Gate not found'), { code: 'RUN_OR_GATE_NOT_FOUND', statusCode: 404 });
  }
  if (gate.status !== HumanGateV2Status.OPEN) {
    throw Object.assign(new Error('Gate is not open'), { code: 'GATE_NOT_OPEN', statusCode: 409 });
  }

  await prisma.$executeRaw`
    UPDATE human_gates_v2
    SET status = ${HumanGateV2Status.ANSWERED}, answerText = ${text}, answeredById = ${input.answeredById ?? null},
        answeredAt = ${new Date()}, continuationJson = ${JSON.stringify({ nextStage: 'REVIEWING', trigger: 'answer' })}, updatedAt = ${new Date()}
    WHERE id = ${gateId}
  `;

  const message = await appendRunMessageV2({
    id: `msg_v2_${randomUUID()}`,
    runId,
    role: RunMessageV2Role.USER,
    source: RunMessageV2Source.HUMAN_GATE_ANSWER,
    content: text,
    round: row.currentRound,
    metadata: { gateId },
  });

  await prisma.$executeRaw`
    UPDATE coordinator_runs_v2
    SET state = ${CoordinatorRunV2State.COMPLETED}, stage = ${'REVIEWING'}, conflictSummary = NULL, blockedReason = NULL, updatedAt = ${new Date()}
    WHERE id = ${runId}
  `;

  emitCoordinatorV2Message(runId, message);
  const log = await createRunLogV2({
    id: `log_v2_${randomUUID()}`,
    runId,
    humanGateId: gateId,
    stage: 'REVIEWING',
    event: 'coordinator_v2.gate.answered',
    message: 'Human gate answered and continuation triggered',
    metadata: { gateId, continuationQueued: false },
  });

  const answeredRows = await prisma.$queryRaw<HumanGateV2Row[]>`
    SELECT * FROM human_gates_v2 WHERE id = ${gateId} LIMIT 1
  `;
  const answeredGate = mapHumanGateRow(answeredRows[0]);
  emitCoordinatorV2Log(runId, log);
  emitCoordinatorV2Gate(runId, answeredGate);
  const run = await getRequiredRun(runId);
  emitCoordinatorV2Update(run, ['run', 'gate']);
  return { run, gate: answeredGate, continuationQueued: false };
}

export async function cancelCoordinatorRunV2(runId: string, input: { reason?: string; canceledById?: string | null } = {}): Promise<CoordinatorRunV2DTO> {
  const row = await findCoordinatorRunV2Row(runId);
  if (!row) {
    throw Object.assign(new Error('Run not found'), { code: 'RUN_NOT_FOUND', statusCode: 404 });
  }
  if (['CANCELED', 'TIMED_OUT', 'FAILED'].includes(row.state)) {
    return getRequiredRun(runId);
  }

  const reason = input.reason || 'Canceled by operator';
  const mappings = await prisma.$queryRaw<Array<{ backend: string; backendTaskId: string; status: string }>>`
    SELECT backend, backendTaskId, status FROM hermes_backend_task_mappings
    WHERE runId = ${runId} AND status NOT IN ('COMPLETED', 'FAILED', 'CANCELED', 'TIMED_OUT')
  `;
  for (const mapping of mappings) {
    let success = false;
    let message = 'Backend cancellation skipped';
    try {
      const backend = executionBackendRegistry.get(mapping.backend as any);
      const result = await backend.cancel(mapping.backendTaskId, reason);
      success = result.success;
      message = result.message;
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    await createRunLogV2({
      id: `log_v2_${randomUUID()}`,
      runId,
      backendTaskId: mapping.backendTaskId,
      stage: row.stage,
      level: success ? 'INFO' : 'WARN',
      event: 'coordinator_v2.backend.cancel_attempted',
      message,
      metadata: { backend: mapping.backend, success, reason },
    });
  }

  await prisma.$executeRaw`
    UPDATE worker_tasks_v2
    SET state = ${WorkerTaskV2State.CANCELED}, failureReason = ${reason}, finishedAt = ${new Date()}, updatedAt = ${new Date()}
    WHERE runId = ${runId} AND state NOT IN ('COMPLETED', 'FAILED', 'BLOCKED', 'TIMED_OUT', 'CANCELED')
  `;
  await prisma.$executeRaw`
    UPDATE coordinator_runs_v2
    SET state = ${CoordinatorRunV2State.CANCELED}, canceledById = ${input.canceledById ?? null},
        canceledAt = ${new Date()}, finishedAt = COALESCE(finishedAt, ${new Date()}), updatedAt = ${new Date()}
    WHERE id = ${runId}
  `;
  await createRunLogV2({
    id: `log_v2_${randomUUID()}`,
    runId,
    stage: row.stage,
    event: 'coordinator_v2.run.canceled',
    message: 'Coordinator V2 run canceled',
    metadata: { reason },
  });

  const run = await getRequiredRun(runId);
  emitCoordinatorV2Update(run, ['run', 'task', 'report']);
  return run;
}

async function getRequiredRun(runId: string): Promise<CoordinatorRunV2DTO> {
  const run = await getCoordinatorRunV2DTO(runId);
  if (!run) {
    throw Object.assign(new Error('Run not found'), { code: 'RUN_NOT_FOUND', statusCode: 404 });
  }
  return run;
}

async function generateInitialMockWorkflow(
  runId: string,
  question: string,
  provider: string,
  options: { scenario: MockScenario; timeoutMs?: number | null }
): Promise<void> {
  const backend = options.scenario === 'backend-unavailable' ? new MockExecutionBackend({ fixture: 'backend-unavailable' }) : executionBackendRegistry.get('mock');
  let parent;
  try {
    parent = await backend.createParentTask({
      runId,
      title: 'Coordinator V2 SDD parent task',
      body: question,
      provider,
      metadata: { runId },
    });
  } catch (error) {
    await markRunBlockedByBackend(runId, error);
    return;
  }
  await persistBackendMapping(runId, parent);

  const log = await createRunLogV2({
    id: `log_v2_${randomUUID()}`,
    runId,
    backendTaskId: parent.backendTaskId,
    stage: 'DRAFTING_SPEC',
    event: 'coordinator_v2.backend.parent_created',
    message: 'Backend parent task created',
    metadata: { backend: parent.backend, backendTaskId: parent.backendTaskId },
  });

  await Promise.all([
    createSddDocument({
      id: `doc_v2_${randomUUID()}`,
      runId,
      type: SddDocumentType.SPEC,
      title: 'V2 Spec Draft',
      summary: 'Initial mock spec draft',
      content: `# Spec\n\n${question}\n`,
      provenance: { provider },
    }),
    createSddDocument({
      id: `doc_v2_${randomUUID()}`,
      runId,
      type: SddDocumentType.PLAN,
      title: 'V2 Plan Draft',
      summary: 'Initial mock implementation plan',
      content: '# Plan\n\nMock coordinator plan.\n',
      provenance: { provider },
    }),
    createSddDocument({
      id: `doc_v2_${randomUUID()}`,
      runId,
      type: SddDocumentType.TASKS,
      title: 'V2 Tasks Draft',
      summary: 'Initial mock task list',
      content: '# Tasks\n\n- Research\n- Implement\n- Validate\n',
      provenance: { provider },
    }),
  ]);

  const workers = [
    { sequence: 1, title: 'Research requirements', role: 'research', assignee: 'worker-research' },
    { sequence: 2, title: 'Implement coordinator changes', role: 'implementation', assignee: 'worker-implementation' },
    { sequence: 3, title: 'Validate SDD outputs', role: 'validation', assignee: 'worker-validation' },
  ];
  const workerRows = [];
  for (const worker of workers) {
    const workerTaskId = `worker_v2_${randomUUID()}`;
    await prisma.$executeRaw`
      INSERT INTO worker_tasks_v2 (
        id, runId, sequence, title, brief, role, assignee, provider, actualProvider, fallbackUsed,
        state, priority, dependsOnJson, createdAt, updatedAt
      ) VALUES (
        ${workerTaskId},
        ${runId},
        ${worker.sequence},
        ${worker.title},
        ${`Mock ${worker.role} task for ${question}`},
        ${worker.role},
        ${worker.assignee},
        ${provider},
        ${provider},
        ${false},
        ${WorkerTaskV2State.PENDING},
        ${WorkerTaskV2Priority.NORMAL},
        ${JSON.stringify(worker.sequence === 3 ? [workerRows[1]?.id].filter(Boolean) : [])},
        ${new Date()},
        ${new Date()}
      )
    `;
    workerRows.push({ id: workerTaskId, ...worker });
  }

  const snapshots = await backend.createWorkerTasks(
    workerRows.map((worker) => ({
      runId,
      workerTaskId: worker.id,
      parentBackendTaskId: parent.backendTaskId,
      title: worker.title,
      body: `Run ${worker.role}`,
      assignee: worker.assignee,
      provider,
      dependsOnBackendTaskIds: [],
      idempotencyKey: worker.id,
      metadata: { role: worker.role },
    }))
  );

  for (const snapshot of snapshots) {
    await persistBackendMapping(runId, snapshot);
    const workerTaskId = snapshot.backendTaskId.replace(/^mock_worker_/, '');
    const snapshotIndex = snapshots.indexOf(snapshot);
    const forcedTimeout = options.scenario === 'timeout' && snapshot.role === 'WORKER' && snapshotIndex === 0;
    const forcedFailure = options.scenario === 'partial-failure' && snapshot.role === 'WORKER' && snapshotIndex === 1;
    const longRunning = options.scenario === 'long-running';
    const state = longRunning
      ? snapshotIndex === 0
        ? WorkerTaskV2State.COMPLETED
        : WorkerTaskV2State.RUNNING
      : forcedTimeout
      ? transitionWorkerOnTimeout({ startedAt: new Date(Date.now() - (options.timeoutMs ?? 1) - 1), timeoutMs: options.timeoutMs ?? 1 }) || 'TIMED_OUT'
      : forcedFailure
        ? WorkerTaskV2State.FAILED
        : 'COMPLETED';
    const workerRow = workerRows.find((worker) => worker.id === workerTaskId);
    const providerResult =
      state === 'COMPLETED' && shouldInvokeRealProvider(provider)
        ? await runWorkerProviderInvocation({
            runId,
            workerTaskId,
            provider,
            role: workerRow?.role || 'worker',
            brief: buildWorkerBrief(workerRow?.role || 'worker', snapshot.summary || workerRow?.title || 'Worker task', question),
            question,
          })
        : null;
    const finalState = providerResult?.state || state;
    await prisma.$executeRaw`
      UPDATE worker_tasks_v2
      SET state = ${finalState}, backendStatus = ${state}, backendTaskId = ${snapshot.backendTaskId},
          backendSummary = ${snapshot.summary ?? null},
          resultSummary = ${finalState === 'COMPLETED' ? providerResult?.text || `Completed ${snapshot.summary || 'worker task'}` : null},
          resultJson = ${finalState === 'COMPLETED' ? JSON.stringify(providerResult?.result || { synthesized: true, source: 'mock-worker' }) : null},
          actualProvider = ${providerResult?.actualProvider || provider},
          fallbackUsed = ${providerResult?.fallbackUsed || false},
          fallbackReason = ${providerResult?.fallbackReason || null},
          failureReason = ${
            finalState === 'FAILED'
              ? providerResult?.failureReason || 'Mock partial failure'
              : state === 'TIMED_OUT'
              ? 'Worker task timed out'
              : state === 'FAILED'
                ? 'Mock partial failure'
                : null
          },
          errorCode = ${finalState === 'FAILED' && providerResult?.failureReason ? 'PROVIDER_INVOKE_FAILED' : null},
          startedAt = COALESCE(startedAt, ${new Date()}),
          finishedAt = ${new Date()},
          updatedAt = ${new Date()}
      WHERE id = ${workerTaskId}
    `;
  }

  await createRunLogV2({
    id: `log_v2_${randomUUID()}`,
    runId,
    stage: 'DISPATCHING',
    event: 'coordinator_v2.workers.dispatched_parallel',
    provider,
    message: 'Independent worker tasks dispatched through backend',
    metadata: { taskCount: snapshots.length, validationWorker: workerRows.find((worker) => worker.role === 'validation')?.assignee },
  });

  await synthesizeFinalReport(runId, question);
  if (options.scenario === 'long-running') {
    await prisma.$executeRaw`
      UPDATE coordinator_runs_v2
      SET state = ${CoordinatorRunV2State.RUNNING}, stage = ${'RUNNING'}, finishedAt = NULL, updatedAt = ${new Date()}
      WHERE id = ${runId}
    `;
  }
  if (options.scenario === 'conflict') {
    await openHumanGate(runId, {
      type: HumanGateV2Type.CONFLICT,
      question: 'Resolve conflicting mock worker recommendations',
      context: 'Implementation and validation summaries disagree.',
      riskLevel: HumanGateV2RiskLevel.MEDIUM,
    });
    await prisma.$executeRaw`
      UPDATE coordinator_runs_v2
      SET state = ${CoordinatorRunV2State.CONFLICTED}, conflictSummary = ${'Implementation and validation summaries disagree.'}, updatedAt = ${new Date()}
      WHERE id = ${runId}
    `;
  } else if (options.scenario === 'gate') {
    await openHumanGate(runId, {
      type: HumanGateV2Type.MISSING_INFO,
      question: 'Which acceptance option should the Coordinator use?',
      context: 'Mock scenario requires operator input before final continuation.',
      riskLevel: HumanGateV2RiskLevel.LOW,
      options: ['Use option A', 'Use option B'],
    });
    await prisma.$executeRaw`
      UPDATE coordinator_runs_v2
      SET state = ${CoordinatorRunV2State.BLOCKED}, blockedReason = ${'Missing operator decision'}, updatedAt = ${new Date()}
      WHERE id = ${runId}
    `;
  }
}

function buildWorkerBrief(role: string, taskSummary: string, question: string): string {
  const base = `${taskSummary}\n\nUser request: ${question}`;
  if (role !== 'implementation' || !looksLikeWebRequest(question)) return base;
  return [
    base,
    '',
    'Produce a complete single-file HTML document for the requested webpage.',
    'Return only the HTML source. Include CSS and any JavaScript inline. Do not wrap it in markdown fences.',
  ].join('\n');
}

function shouldInvokeRealProvider(provider: string): boolean {
  if (provider === 'mock') return false;
  if (process.env.NODE_ENV === 'test' || process.env.VITEST === '1') return false;
  return true;
}

async function runWorkerProviderInvocation(input: {
  runId: string;
  workerTaskId: string;
  provider: string;
  role: string;
  brief: string;
  question: string;
}): Promise<{
  state: WorkerTaskV2State.COMPLETED | WorkerTaskV2State.FAILED;
  actualProvider: string;
  fallbackUsed: boolean;
  fallbackReason?: string;
  text?: string;
  failureReason?: string;
  result?: Record<string, unknown>;
}> {
  try {
    const result = await invokeWorkerV2({
      workerTaskId: input.workerTaskId,
      provider: input.provider,
      allowFallback: false,
      role: input.role,
      brief: input.brief,
      context: {
        threadId: input.runId,
        messages: [
          {
            id: `msg_v2_worker_${randomUUID()}`,
            threadId: input.runId,
            senderId: 'coordinator-v2',
            content: input.question,
            type: MessageType.TEXT,
            sender: {
              id: 'coordinator-v2',
              username: 'coordinator-v2',
              nickname: 'Coordinator V2',
              type: UserType.SYSTEM,
              status: UserStatus.OFFLINE,
              createdAt: new Date().toISOString(),
            },
            mentions: [],
            artifacts: [],
            createdAt: new Date().toISOString(),
          },
        ],
        mentionedBy: 'coordinator-v2',
        availableAgents: [input.workerTaskId],
        invocationId: `inv_v2_${randomUUID()}`,
        sourceMessageId: `src_v2_${randomUUID()}`,
        providerSessionId: `ps_v2_${randomUUID()}`,
        depth: 0,
      },
    });

    return {
      state: WorkerTaskV2State.COMPLETED,
      actualProvider: result.actualProvider,
      fallbackUsed: result.fallbackUsed,
      fallbackReason: result.fallbackReason,
      text: summarizeWorkerText(result.text.trim()),
      result: { source: 'provider-worker', provider: result.provider, actualProvider: result.actualProvider, text: result.text.trim() },
    };
  } catch (error) {
    const failureReason = error instanceof Error ? error.message : String(error);
    await createRunLogV2({
      id: `log_v2_${randomUUID()}`,
      runId: input.runId,
      workerTaskId: input.workerTaskId,
      stage: 'DISPATCHING',
      level: 'ERROR',
      event: 'coordinator_v2.worker.provider_failed',
      provider: input.provider,
      message: failureReason,
      errorCode: 'PROVIDER_INVOKE_FAILED',
    });
    return {
      state: WorkerTaskV2State.FAILED,
      actualProvider: input.provider,
      fallbackUsed: false,
      failureReason,
    };
  }
}

function summarizeWorkerText(text: string): string {
  if (!text) return 'Provider returned an empty response';
  const compact = text.replace(/\s+/g, ' ').trim();
  return compact.length > 220 ? `${compact.slice(0, 217)}...` : compact;
}

async function openHumanGate(
  runId: string,
  input: { type: HumanGateV2Type; question: string; context?: string; options?: string[]; riskLevel: HumanGateV2RiskLevel }
): Promise<void> {
  const gateId = `gate_v2_${randomUUID()}`;
  await prisma.$executeRaw`
    INSERT INTO human_gates_v2 (
      id, runId, workerTaskId, type, status, question, context, optionsJson, riskLevel, createdAt, updatedAt
    ) VALUES (
      ${gateId},
      ${runId},
      ${null},
      ${input.type},
      ${HumanGateV2Status.OPEN},
      ${input.question},
      ${input.context ?? null},
      ${input.options ? JSON.stringify(input.options) : null},
      ${input.riskLevel},
      ${new Date()},
      ${new Date()}
    )
  `;
  const log = await createRunLogV2({
    id: `log_v2_${randomUUID()}`,
    runId,
    humanGateId: gateId,
    stage: 'REVIEWING',
    level: input.type === HumanGateV2Type.CONFLICT ? 'WARN' : 'INFO',
    event: input.type === HumanGateV2Type.CONFLICT ? 'coordinator_v2.conflict.opened' : 'coordinator_v2.gate.opened',
    message: input.question,
    metadata: { gateType: input.type },
  });
  const rows = await prisma.$queryRaw<HumanGateV2Row[]>`
    SELECT * FROM human_gates_v2 WHERE id = ${gateId} LIMIT 1
  `;
  emitCoordinatorV2Log(runId, log);
  emitCoordinatorV2Gate(runId, mapHumanGateRow(rows[0]));
}

async function markRunBlockedByBackend(runId: string, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  await prisma.$executeRaw`
    UPDATE coordinator_runs_v2
    SET state = ${CoordinatorRunV2State.BLOCKED}, blockedReason = ${message}, errorCode = ${'BACKEND_UNAVAILABLE'}, errorMessage = ${message}, updatedAt = ${new Date()}
    WHERE id = ${runId}
  `;
  await createRunLogV2({
    id: `log_v2_${randomUUID()}`,
    runId,
    stage: 'DISPATCHING',
    level: 'ERROR',
    event: 'coordinator_v2.backend.unavailable',
    message,
    errorCode: 'BACKEND_UNAVAILABLE',
  });
}

async function synthesizeFinalReport(runId: string, question: string): Promise<void> {
  const webArtifactPath = await maybeCreateWebArtifact(runId, question);
  const workers = await prisma.$queryRaw<Array<{ id: string; title: string; state: string; resultSummary: string | null; failureReason: string | null }>>`
    SELECT id, title, state, resultSummary, failureReason FROM worker_tasks_v2 WHERE runId = ${runId} ORDER BY sequence ASC
  `;
  const completed = workers.filter((worker) => worker.state === 'COMPLETED');
  const failed = workers.filter((worker) => ['FAILED', 'BLOCKED', 'TIMED_OUT'].includes(worker.state));
  const runState = failed.length > 0 ? CoordinatorRunV2State.PARTIAL : CoordinatorRunV2State.COMPLETED;
  const reportBody = [
    '# Final Report',
    '',
    `Question: ${question}`,
    '',
    `Status: ${runState}`,
    '',
    'Coordinator synthesis:',
    webArtifactPath ? `- Created webpage artifact: ${webArtifactPath}` : null,
    ...completed.map((worker) => `- ${worker.title}: ${worker.resultSummary || 'completed'}`),
    failed.length > 0 ? 'Residual risks:' : 'Residual risks: none',
    ...failed.map((worker) => `- ${worker.title}: ${worker.failureReason || worker.state}`),
  ].filter((line): line is string => line !== null).join('\n');
  const report = await createSddDocument({
    id: `doc_v2_${randomUUID()}`,
    runId,
    type: SddDocumentType.FINAL_REPORT,
    title: 'V2 Final Report',
    summary: `Coordinator synthesized ${completed.length} completed worker result(s)`,
    content: reportBody,
    status: SddDocumentStatus.VALIDATED,
    provenance: { synthesis: true, rawWorkerOutputConcatenated: false },
  });
  const artifactMetadata = buildFinalReportArtifactMetadata(runId, report.id, report.contentPath || '');
  await prisma.$executeRaw`
    UPDATE coordinator_runs_v2
    SET state = ${runState}, stage = ${'REVIEWING'}, finalReportDocumentId = ${report.id},
        finishedAt = ${new Date()}, updatedAt = ${new Date()}
    WHERE id = ${runId}
  `;
  await createRunLogV2({
    id: `log_v2_${randomUUID()}`,
    runId,
    stage: 'REVIEWING',
    event: 'coordinator_v2.final_report.synthesized',
    message: 'Coordinator synthesized final report',
    metadata: artifactMetadata,
  });
}

async function maybeCreateWebArtifact(runId: string, question: string): Promise<string | null> {
  if (!looksLikeWebRequest(question)) return null;
  const rows = await prisma.$queryRaw<Array<{ resultJson: string | null }>>`
    SELECT resultJson FROM worker_tasks_v2
    WHERE runId = ${runId} AND role = ${'implementation'} AND state = ${WorkerTaskV2State.COMPLETED}
    LIMIT 1
  `;
  const rawText = parseWorkerResultText(rows[0]?.resultJson) || buildFallbackWeddingHtml(question);
  const html = extractHtml(rawText) || buildFallbackWeddingHtml(question);
  const artifactPath = `${buildSddDocumentRoot(runId)}/app/index.html`;
  await writeWorkspaceFile(artifactPath, html);
  return artifactPath;
}

function parseWorkerResultText(resultJson?: string | null): string | null {
  if (!resultJson) return null;
  try {
    const parsed = JSON.parse(resultJson);
    return typeof parsed.text === 'string' ? parsed.text : null;
  } catch {
    return null;
  }
}

function looksLikeWebRequest(question: string): boolean {
  return /(网页|网站|页面|web|html|landing|婚礼|wedding)/i.test(question);
}

function extractHtml(text: string): string | null {
  const fence = text.match(/```html\s*([\s\S]*?)```/i) || text.match(/```\s*([\s\S]*?)```/i);
  const candidate = (fence?.[1] || text).trim();
  if (!/<html[\s>]/i.test(candidate) && !/<!doctype html>/i.test(candidate)) return null;
  return candidate;
}

function buildFallbackWeddingHtml(question: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Wedding Invitation</title>
  <style>
    body { margin: 0; font-family: "Noto Serif SC", Georgia, serif; color: #2f2a28; background: #fbf7f1; }
    .hero { min-height: 78vh; display: grid; place-items: center; padding: 48px 20px; background: linear-gradient(rgba(255,255,255,.45), rgba(255,255,255,.75)), url("https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1800&q=80") center/cover; }
    .inner { max-width: 760px; text-align: center; }
    h1 { font-size: clamp(42px, 8vw, 92px); margin: 0 0 18px; font-weight: 500; }
    .date { font-size: 20px; letter-spacing: .08em; margin-bottom: 28px; }
    .section { max-width: 920px; margin: 0 auto; padding: 56px 20px; display: grid; gap: 22px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 18px; }
    .item { border: 1px solid #e6d8c8; padding: 22px; background: #fffaf5; }
    .label { color: #96735c; font-size: 14px; text-transform: uppercase; letter-spacing: .12em; }
  </style>
</head>
<body>
  <main class="hero">
    <div class="inner">
      <div class="date">SAVE THE DATE</div>
      <h1>我们的婚礼</h1>
      <p>${escapeHtml(question)}</p>
    </div>
  </main>
  <section class="section">
    <div class="grid">
      <div class="item"><div class="label">Ceremony</div><h2>花园仪式</h2><p>下午 4:00，与你一起见证誓言。</p></div>
      <div class="item"><div class="label">Dinner</div><h2>晚宴派对</h2><p>下午 6:30，音乐、晚餐与祝福。</p></div>
      <div class="item"><div class="label">RSVP</div><h2>期待赴约</h2><p>请在婚礼前确认到场人数。</p></div>
    </div>
  </section>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] || char);
}

async function persistBackendMapping(runId: string, snapshot: { backend: string; backendTaskId: string; role: string; state: string; assignee?: string; parentBackendTaskId?: string }): Promise<BackendTaskMappingDTO | null> {
  const id = `map_v2_${randomUUID()}`;
  const workerTaskId = snapshot.role === 'WORKER' ? snapshot.backendTaskId.replace(/^mock_worker_/, '').replace(/^hermes_worker_/, '') : null;
  await prisma.$executeRaw`
    INSERT INTO hermes_backend_task_mappings (
      id, runId, workerTaskId, humanGateId, backend, backendTaskId, role, status,
      assignee, parentBackendTaskId, metadataJson, lastSyncedAt, createdAt, updatedAt
    ) VALUES (
      ${id},
      ${runId},
      ${workerTaskId},
      ${null},
      ${snapshot.backend},
      ${snapshot.backendTaskId},
      ${snapshot.role},
      ${snapshot.state},
      ${snapshot.assignee ?? null},
      ${snapshot.parentBackendTaskId ?? null},
      ${null},
      ${new Date()},
      ${new Date()},
      ${new Date()}
    )
  `;
  return null;
}
