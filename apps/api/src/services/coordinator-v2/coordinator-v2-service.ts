import { randomUUID } from 'node:crypto';
import {
  BackendTaskMappingDTO,
  ContinueCoordinatorRunV2Request,
  CoordinatorRunV2DTO,
  CoordinatorRunV2State,
  CreateCoordinatorRunV2Request,
  RunLogV2DTO,
  RunMessageV2Role,
  RunMessageV2Source,
  SddDocumentType,
  WorkerTaskV2Priority,
  WorkerTaskV2State,
} from '@agent-im/shared';
import { prisma } from '../../prisma';
import { createRunLogV2, listRunLogsV2 } from './coordinator-v2-logs';
import { appendRunMessageV2 } from './coordinator-v2-messages';
import { createCoordinatorRunV2Row, findCoordinatorRunV2Row, getCoordinatorRunV2DTO } from './coordinator-v2-repo';
import { executionBackendRegistry } from './execution-backend';
import { HermesExecutionBackend } from './hermes-execution-backend';
import { MockExecutionBackend } from './mock-execution-backend';
import { buildSddDocumentRoot, createSddDocument } from './sdd-document-service';
import { selectCoordinatorV2Providers } from './provider-policy';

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

  await createRunLogV2({
    id: `log_v2_${randomUUID()}`,
    runId: id,
    stage: 'DRAFTING_SPEC',
    event: 'coordinator_v2.run.created',
    provider: providers.primaryProvider,
    message: 'Coordinator V2 run created',
    metadata: { backend: input.backend ?? 'mock', providers: providers.requestedProviders },
  });

  await generateInitialMockWorkflow(id, question, providers.primaryProvider);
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

  await createRunLogV2({
    id: `log_v2_${randomUUID()}`,
    runId,
    stage: row.stage,
    event: 'coordinator_v2.run.continued',
    message: 'Coordinator V2 continuation appended',
    metadata: { nextAction, round },
  });

  const run = await getRequiredRun(runId);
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

async function getRequiredRun(runId: string): Promise<CoordinatorRunV2DTO> {
  const run = await getCoordinatorRunV2DTO(runId);
  if (!run) {
    throw Object.assign(new Error('Run not found'), { code: 'RUN_NOT_FOUND', statusCode: 404 });
  }
  return run;
}

async function generateInitialMockWorkflow(runId: string, question: string, provider: string): Promise<void> {
  const backend = executionBackendRegistry.get('mock');
  const parent = await backend.createParentTask({
    runId,
    title: 'Coordinator V2 SDD parent task',
    body: question,
    provider,
    metadata: { runId },
  });
  await persistBackendMapping(runId, parent);

  await createRunLogV2({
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
    await prisma.$executeRaw`
      UPDATE worker_tasks_v2
      SET state = ${snapshot.state}, backendStatus = ${snapshot.state}, backendTaskId = ${snapshot.backendTaskId},
          backendSummary = ${snapshot.summary ?? null}, startedAt = COALESCE(startedAt, ${new Date()}), updatedAt = ${new Date()}
      WHERE id = ${workerTaskId}
    `;
  }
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
