import {
  BackendTaskMappingDTO,
  CoordinatorRunV2DTO,
  CoordinatorRunV2Stage,
  CoordinatorRunV2State,
  ExecutionBackendId,
  HumanGateV2DTO,
  HumanGateV2RiskLevel,
  HumanGateV2Status,
  HumanGateV2Type,
  SddDocumentDTO,
  SddDocumentStatus,
  SddDocumentType,
  V2FallbackState,
  WorkerTaskV2DTO,
  WorkerTaskV2Priority,
  WorkerTaskV2State,
} from '@agent-im/shared';
import { prisma } from '../../prisma';
import { listRunMessageV2Rows, mapRunMessageRow, RunMessageV2Row } from './coordinator-v2-messages';

export interface CoordinatorRunV2Row {
  id: string;
  createdById: string | null;
  question: string;
  stage: string;
  state: string;
  providerListJson: string;
  primaryProvider: string;
  fallbackAllowed: boolean;
  fallbackState: string;
  interactiveDefault: boolean;
  currentRound: number;
  executionBackend: string;
  backendParentTaskId: string | null;
  sddDocumentRoot: string | null;
  finalReportDocumentId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  blockedReason: string | null;
  conflictSummary: string | null;
  canceledById: string | null;
  timeoutMs: number | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  canceledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SddDocumentRow {
  id: string;
  runId: string;
  type: string;
  status: string;
  version: number;
  title: string;
  summary: string | null;
  content: string | null;
  contentPath: string | null;
  artifactId: string | null;
  provenanceJson: string | null;
  validationJson: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WorkerTaskV2Row {
  id: string;
  runId: string;
  sequence: number;
  title: string;
  brief: string;
  role: string;
  assignee: string | null;
  provider: string;
  actualProvider: string | null;
  fallbackUsed: boolean;
  fallbackReason: string | null;
  state: string;
  priority: string;
  dependsOnJson: string | null;
  backendTaskId: string | null;
  backendStatus: string | null;
  backendSummary: string | null;
  resultSummary: string | null;
  resultJson: string | null;
  blockedReason: string | null;
  failureReason: string | null;
  errorCode: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface HumanGateV2Row {
  id: string;
  runId: string;
  workerTaskId: string | null;
  type: string;
  status: string;
  question: string;
  context: string | null;
  optionsJson: string | null;
  riskLevel: string;
  answerText: string | null;
  answeredById: string | null;
  answeredAt: Date | null;
  continuationJson: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface HermesBackendTaskMappingRow {
  id: string;
  runId: string;
  workerTaskId: string | null;
  humanGateId: string | null;
  backend: string;
  backendTaskId: string;
  role: string;
  status: string;
  assignee: string | null;
  parentBackendTaskId: string | null;
  metadataJson: string | null;
  lastSyncedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateCoordinatorRunV2RepoInput {
  id: string;
  createdById?: string | null;
  question: string;
  providerList: string[];
  primaryProvider: string;
  fallbackAllowed: boolean;
  interactiveDefault: boolean;
  executionBackend: ExecutionBackendId;
  sddDocumentRoot?: string | null;
  timeoutMs?: number | null;
}

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function dateToIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

export function mapSddDocumentRow(row: SddDocumentRow): SddDocumentDTO {
  return {
    id: row.id,
    runId: row.runId,
    type: row.type as SddDocumentType,
    status: row.status as SddDocumentStatus,
    version: row.version,
    title: row.title,
    summary: row.summary,
    content: row.content,
    contentPath: row.contentPath,
    artifactId: row.artifactId,
    provenance: parseJson(row.provenanceJson, null),
    validation: parseJson(row.validationJson, null),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapWorkerTaskRow(row: WorkerTaskV2Row): WorkerTaskV2DTO {
  return {
    id: row.id,
    runId: row.runId,
    sequence: row.sequence,
    title: row.title,
    brief: row.brief,
    role: row.role,
    assignee: row.assignee,
    provider: row.provider,
    actualProvider: row.actualProvider,
    fallbackUsed: row.fallbackUsed,
    fallbackReason: row.fallbackReason,
    state: row.state as WorkerTaskV2State,
    priority: row.priority as WorkerTaskV2Priority,
    dependsOn: parseJson(row.dependsOnJson, []),
    backendTaskId: row.backendTaskId,
    backendStatus: row.backendStatus as WorkerTaskV2DTO['backendStatus'],
    backendSummary: row.backendSummary,
    resultSummary: row.resultSummary,
    result: parseJson(row.resultJson, null),
    blockedReason: row.blockedReason,
    failureReason: row.failureReason,
    errorCode: row.errorCode,
    startedAt: dateToIso(row.startedAt),
    finishedAt: dateToIso(row.finishedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapHumanGateRow(row: HumanGateV2Row): HumanGateV2DTO {
  return {
    id: row.id,
    runId: row.runId,
    workerTaskId: row.workerTaskId,
    type: row.type as HumanGateV2Type,
    status: row.status as HumanGateV2Status,
    question: row.question,
    context: row.context,
    options: parseJson(row.optionsJson, null),
    riskLevel: row.riskLevel as HumanGateV2RiskLevel,
    answerText: row.answerText,
    answeredById: row.answeredById,
    answeredAt: dateToIso(row.answeredAt),
    continuation: parseJson(row.continuationJson, null),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapBackendMappingRow(row: HermesBackendTaskMappingRow): BackendTaskMappingDTO {
  return {
    id: row.id,
    runId: row.runId,
    workerTaskId: row.workerTaskId,
    humanGateId: row.humanGateId,
    backend: row.backend as ExecutionBackendId,
    backendTaskId: row.backendTaskId,
    role: row.role as BackendTaskMappingDTO['role'],
    status: row.status as BackendTaskMappingDTO['status'],
    assignee: row.assignee,
    parentBackendTaskId: row.parentBackendTaskId,
    metadata: parseJson(row.metadataJson, null),
    lastSyncedAt: dateToIso(row.lastSyncedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapCoordinatorRunRow(
  row: CoordinatorRunV2Row,
  related: {
    documents?: SddDocumentRow[];
    workerTasks?: WorkerTaskV2Row[];
    humanGates?: HumanGateV2Row[];
    messages?: RunMessageV2Row[];
    backendMappings?: HermesBackendTaskMappingRow[];
  } = {}
): CoordinatorRunV2DTO {
  return {
    id: row.id,
    createdById: row.createdById,
    question: row.question,
    stage: row.stage as CoordinatorRunV2Stage,
    state: row.state as CoordinatorRunV2State,
    providerList: parseJson(row.providerListJson, []),
    primaryProvider: row.primaryProvider,
    fallbackAllowed: row.fallbackAllowed,
    fallbackState: row.fallbackState as V2FallbackState,
    interactiveDefault: row.interactiveDefault,
    currentRound: row.currentRound,
    executionBackend: row.executionBackend as ExecutionBackendId,
    backendParentTaskId: row.backendParentTaskId,
    sddDocumentRoot: row.sddDocumentRoot,
    finalReportDocumentId: row.finalReportDocumentId,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    blockedReason: row.blockedReason,
    conflictSummary: row.conflictSummary,
    canceledById: row.canceledById,
    timeoutMs: row.timeoutMs,
    startedAt: dateToIso(row.startedAt),
    finishedAt: dateToIso(row.finishedAt),
    canceledAt: dateToIso(row.canceledAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    documents: (related.documents || []).map(mapSddDocumentRow),
    workerTasks: (related.workerTasks || []).map(mapWorkerTaskRow),
    humanGates: (related.humanGates || []).map(mapHumanGateRow),
    messages: (related.messages || []).map(mapRunMessageRow),
    backendMappings: (related.backendMappings || []).map(mapBackendMappingRow),
  };
}

export async function createCoordinatorRunV2Row(input: CreateCoordinatorRunV2RepoInput): Promise<void> {
  const now = new Date();
  await prisma.$executeRaw`
    INSERT INTO coordinator_runs_v2 (
      id, createdById, question, stage, state, providerListJson, primaryProvider, fallbackAllowed,
      fallbackState, interactiveDefault, currentRound, executionBackend, sddDocumentRoot,
      timeoutMs, startedAt, createdAt, updatedAt
    ) VALUES (
      ${input.id},
      ${input.createdById ?? null},
      ${input.question},
      ${CoordinatorRunV2Stage.DRAFTING_SPEC},
      ${CoordinatorRunV2State.DRAFTING_SPEC},
      ${JSON.stringify(input.providerList)},
      ${input.primaryProvider},
      ${input.fallbackAllowed},
      ${V2FallbackState.NONE},
      ${input.interactiveDefault},
      ${1},
      ${input.executionBackend},
      ${input.sddDocumentRoot ?? null},
      ${input.timeoutMs ?? null},
      ${now},
      ${now},
      ${now}
    )
  `;
}

export async function findCoordinatorRunV2Row(id: string): Promise<CoordinatorRunV2Row | null> {
  const rows = await prisma.$queryRaw<CoordinatorRunV2Row[]>`
    SELECT * FROM coordinator_runs_v2 WHERE id = ${id} LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function getCoordinatorRunV2DTO(id: string): Promise<CoordinatorRunV2DTO | null> {
  const run = await findCoordinatorRunV2Row(id);
  if (!run) return null;
  const [documents, workerTasks, humanGates, messages, backendMappings] = await Promise.all([
    listSddDocumentRows(id),
    listWorkerTaskV2Rows(id),
    listHumanGateV2Rows(id),
    listRunMessageV2Rows(id),
    listBackendTaskMappingRows(id),
  ]);
  return mapCoordinatorRunRow(run, { documents, workerTasks, humanGates, messages, backendMappings });
}

export async function listSddDocumentRows(runId: string): Promise<SddDocumentRow[]> {
  return prisma.$queryRaw<SddDocumentRow[]>`
    SELECT * FROM sdd_documents WHERE runId = ${runId} ORDER BY type ASC, version ASC
  `;
}

export async function listWorkerTaskV2Rows(runId: string): Promise<WorkerTaskV2Row[]> {
  return prisma.$queryRaw<WorkerTaskV2Row[]>`
    SELECT * FROM worker_tasks_v2 WHERE runId = ${runId} ORDER BY sequence ASC
  `;
}

export async function listHumanGateV2Rows(runId: string): Promise<HumanGateV2Row[]> {
  return prisma.$queryRaw<HumanGateV2Row[]>`
    SELECT * FROM human_gates_v2 WHERE runId = ${runId} ORDER BY createdAt ASC
  `;
}

export async function listBackendTaskMappingRows(runId: string): Promise<HermesBackendTaskMappingRow[]> {
  return prisma.$queryRaw<HermesBackendTaskMappingRow[]>`
    SELECT * FROM hermes_backend_task_mappings WHERE runId = ${runId} ORDER BY createdAt ASC
  `;
}
