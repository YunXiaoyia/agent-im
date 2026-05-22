import { prisma } from '../prisma';

export type CollaborationRunRow = {
  id: string;
  threadId: string;
  workroomThreadId: string | null;
  initiatorId: string;
  callbackToId: string;
  question: string;
  context: string | null;
  plan: string | null;
  runBrief: string | null;
  loopState: string | null;
  finalReport: string | null;
  handoffDigest: string | null;
  dispatchStrategy: string;
  triggerType: string;
  searchEvidenceRefs: string | null;
  overrideReason: string | null;
  idempotencyKey: string;
  timeoutMs: number | null;
  state: string;
  errorMessage: string | null;
  canceledById: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  canceledAt: Date | null;
};

export type CollaborationParticipantRow = {
  id: string;
  collaborationId: string;
  targetUserId: string;
  invocationId: string | null;
  role: string | null;
  taskTitle: string | null;
  taskPrompt: string | null;
  priority: string;
  dependsOn: string | null;
  handoffDigest: string | null;
  resultDigest: string | null;
  state: string;
  errorMessage: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
};

export type CollaborationConflictRow = {
  id: string;
  collaborationId: string;
  type: string;
  subjectKey: string;
  participantIds: string;
  details: string | null;
  state: string;
  createdAt: Date;
  resolvedAt: Date | null;
};

export async function findCollaborationRunById(id: string): Promise<CollaborationRunRow | null> {
  const rows = await prisma.$queryRaw<CollaborationRunRow[]>`
    SELECT *
    FROM collaboration_runs
    WHERE id = ${id}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function findCollaborationRunByKey(threadId: string, initiatorId: string, idempotencyKey: string): Promise<CollaborationRunRow | null> {
  const rows = await prisma.$queryRaw<CollaborationRunRow[]>`
    SELECT *
    FROM collaboration_runs
    WHERE threadId = ${threadId}
      AND initiatorId = ${initiatorId}
      AND idempotencyKey = ${idempotencyKey}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function listCollaborationRunsByThread(threadId: string): Promise<CollaborationRunRow[]> {
  return prisma.$queryRaw<CollaborationRunRow[]>`
    SELECT *
    FROM collaboration_runs
    WHERE threadId = ${threadId}
    ORDER BY createdAt DESC
  `;
}

export async function insertCollaborationRun(input: CollaborationRunRow): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO collaboration_runs (
      id, threadId, workroomThreadId, initiatorId, callbackToId, question, context, plan, runBrief, loopState, finalReport, handoffDigest, dispatchStrategy, triggerType,
      searchEvidenceRefs, overrideReason, idempotencyKey, timeoutMs, state, errorMessage,
      canceledById, createdAt, startedAt, finishedAt, canceledAt, updatedAt
    ) VALUES (
      ${input.id},
      ${input.threadId},
      ${input.workroomThreadId},
      ${input.initiatorId},
      ${input.callbackToId},
      ${input.question},
      ${input.context},
      ${input.plan},
      ${input.runBrief},
      ${input.loopState},
      ${input.finalReport},
      ${input.handoffDigest},
      ${input.dispatchStrategy},
      ${input.triggerType},
      ${input.searchEvidenceRefs},
      ${input.overrideReason},
      ${input.idempotencyKey},
      ${input.timeoutMs},
      ${input.state},
      ${input.errorMessage},
      ${input.canceledById},
      ${input.createdAt},
      ${input.startedAt},
      ${input.finishedAt},
      ${input.canceledAt},
      ${input.createdAt}
    )
  `;
}

export async function updateCollaborationRun(
  id: string,
  input: Partial<
    Pick<
      CollaborationRunRow,
      | 'state'
      | 'workroomThreadId'
      | 'errorMessage'
      | 'canceledById'
      | 'startedAt'
      | 'finishedAt'
      | 'canceledAt'
      | 'context'
      | 'plan'
      | 'runBrief'
      | 'loopState'
      | 'finalReport'
      | 'handoffDigest'
      | 'dispatchStrategy'
      | 'searchEvidenceRefs'
      | 'overrideReason'
      | 'timeoutMs'
    >
  >
): Promise<void> {
  await prisma.$executeRaw`
    UPDATE collaboration_runs
    SET
      state = COALESCE(${input.state}, state),
      workroomThreadId = COALESCE(${input.workroomThreadId}, workroomThreadId),
      errorMessage = COALESCE(${input.errorMessage}, errorMessage),
      canceledById = COALESCE(${input.canceledById}, canceledById),
      startedAt = COALESCE(${input.startedAt}, startedAt),
      finishedAt = COALESCE(${input.finishedAt}, finishedAt),
      canceledAt = COALESCE(${input.canceledAt}, canceledAt),
      context = COALESCE(${input.context}, context),
      plan = COALESCE(${input.plan}, plan),
      runBrief = COALESCE(${input.runBrief}, runBrief),
      loopState = COALESCE(${input.loopState}, loopState),
      finalReport = COALESCE(${input.finalReport}, finalReport),
      handoffDigest = COALESCE(${input.handoffDigest}, handoffDigest),
      dispatchStrategy = COALESCE(${input.dispatchStrategy}, dispatchStrategy),
      searchEvidenceRefs = COALESCE(${input.searchEvidenceRefs}, searchEvidenceRefs),
      overrideReason = COALESCE(${input.overrideReason}, overrideReason),
      timeoutMs = COALESCE(${input.timeoutMs}, timeoutMs),
      updatedAt = CURRENT_TIMESTAMP
    WHERE id = ${id}
  `;
}

export async function findCollaborationParticipantById(id: string): Promise<CollaborationParticipantRow | null> {
  const rows = await prisma.$queryRaw<CollaborationParticipantRow[]>`
    SELECT *
    FROM collaboration_participants
    WHERE id = ${id}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function findCollaborationParticipantByInvocationId(invocationId: string): Promise<CollaborationParticipantRow | null> {
  const rows = await prisma.$queryRaw<CollaborationParticipantRow[]>`
    SELECT *
    FROM collaboration_participants
    WHERE invocationId = ${invocationId}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function listCollaborationParticipantsByRunId(collaborationId: string): Promise<CollaborationParticipantRow[]> {
  return prisma.$queryRaw<CollaborationParticipantRow[]>`
    SELECT *
    FROM collaboration_participants
    WHERE collaborationId = ${collaborationId}
    ORDER BY createdAt ASC
  `;
}

export async function insertCollaborationParticipant(input: CollaborationParticipantRow): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO collaboration_participants (
      id, collaborationId, targetUserId, invocationId, role, taskTitle, taskPrompt, priority, dependsOn,
      handoffDigest, resultDigest, state, errorMessage, createdAt, startedAt, finishedAt
    ) VALUES (
      ${input.id},
      ${input.collaborationId},
      ${input.targetUserId},
      ${input.invocationId},
      ${input.role},
      ${input.taskTitle},
      ${input.taskPrompt},
      ${input.priority},
      ${input.dependsOn},
      ${input.handoffDigest},
      ${input.resultDigest},
      ${input.state},
      ${input.errorMessage},
      ${input.createdAt},
      ${input.startedAt},
      ${input.finishedAt}
    )
  `;
}

export async function updateCollaborationParticipant(
  id: string,
  input: Partial<
    Pick<
      CollaborationParticipantRow,
      | 'invocationId'
      | 'role'
      | 'taskTitle'
      | 'taskPrompt'
      | 'priority'
      | 'dependsOn'
      | 'handoffDigest'
      | 'resultDigest'
      | 'state'
      | 'errorMessage'
      | 'startedAt'
      | 'finishedAt'
    >
  >
): Promise<void> {
  await prisma.$executeRaw`
    UPDATE collaboration_participants
    SET
      invocationId = COALESCE(${input.invocationId}, invocationId),
      role = COALESCE(${input.role}, role),
      taskTitle = COALESCE(${input.taskTitle}, taskTitle),
      taskPrompt = COALESCE(${input.taskPrompt}, taskPrompt),
      priority = COALESCE(${input.priority}, priority),
      dependsOn = COALESCE(${input.dependsOn}, dependsOn),
      handoffDigest = COALESCE(${input.handoffDigest}, handoffDigest),
      resultDigest = COALESCE(${input.resultDigest}, resultDigest),
      state = COALESCE(${input.state}, state),
      errorMessage = COALESCE(${input.errorMessage}, errorMessage),
      startedAt = COALESCE(${input.startedAt}, startedAt),
      finishedAt = COALESCE(${input.finishedAt}, finishedAt)
    WHERE id = ${id}
  `;
}

export async function listCollaborationConflictsByRunId(collaborationId: string): Promise<CollaborationConflictRow[]> {
  return prisma.$queryRaw<CollaborationConflictRow[]>`
    SELECT *
    FROM collaboration_conflicts
    WHERE collaborationId = ${collaborationId}
    ORDER BY createdAt ASC
  `;
}

export async function insertCollaborationConflict(input: CollaborationConflictRow): Promise<void> {
  await prisma.$executeRaw`
    INSERT OR IGNORE INTO collaboration_conflicts (
      id, collaborationId, type, subjectKey, participantIds, details, state, createdAt, resolvedAt
    ) VALUES (
      ${input.id},
      ${input.collaborationId},
      ${input.type},
      ${input.subjectKey},
      ${input.participantIds},
      ${input.details},
      ${input.state},
      ${input.createdAt},
      ${input.resolvedAt}
    )
  `;
}
