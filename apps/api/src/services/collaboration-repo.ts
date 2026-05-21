import { prisma } from '../prisma';

export type CollaborationRunRow = {
  id: string;
  threadId: string;
  initiatorId: string;
  callbackToId: string;
  question: string;
  context: string | null;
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
  state: string;
  errorMessage: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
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
      id, threadId, initiatorId, callbackToId, question, context, triggerType,
      searchEvidenceRefs, overrideReason, idempotencyKey, timeoutMs, state, errorMessage,
      canceledById, createdAt, startedAt, finishedAt, canceledAt, updatedAt
    ) VALUES (
      ${input.id},
      ${input.threadId},
      ${input.initiatorId},
      ${input.callbackToId},
      ${input.question},
      ${input.context},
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
      'state' | 'errorMessage' | 'canceledById' | 'startedAt' | 'finishedAt' | 'canceledAt' | 'context' | 'searchEvidenceRefs' | 'overrideReason' | 'timeoutMs'
    >
  >
): Promise<void> {
  await prisma.$executeRaw`
    UPDATE collaboration_runs
    SET
      state = COALESCE(${input.state}, state),
      errorMessage = COALESCE(${input.errorMessage}, errorMessage),
      canceledById = COALESCE(${input.canceledById}, canceledById),
      startedAt = COALESCE(${input.startedAt}, startedAt),
      finishedAt = COALESCE(${input.finishedAt}, finishedAt),
      canceledAt = COALESCE(${input.canceledAt}, canceledAt),
      context = COALESCE(${input.context}, context),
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
      id, collaborationId, targetUserId, invocationId, state, errorMessage, createdAt, startedAt, finishedAt
    ) VALUES (
      ${input.id},
      ${input.collaborationId},
      ${input.targetUserId},
      ${input.invocationId},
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
  input: Partial<Pick<CollaborationParticipantRow, 'invocationId' | 'state' | 'errorMessage' | 'startedAt' | 'finishedAt'>>
): Promise<void> {
  await prisma.$executeRaw`
    UPDATE collaboration_participants
    SET
      invocationId = COALESCE(${input.invocationId}, invocationId),
      state = COALESCE(${input.state}, state),
      errorMessage = COALESCE(${input.errorMessage}, errorMessage),
      startedAt = COALESCE(${input.startedAt}, startedAt),
      finishedAt = COALESCE(${input.finishedAt}, finishedAt)
    WHERE id = ${id}
  `;
}
