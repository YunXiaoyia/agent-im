import { prisma } from '../prisma';

export type InvocationRow = {
  id: string;
  threadId: string;
  agentUserId: string;
  sourceMessageId: string;
  providerSessionId: string | null;
  collaborationId: string | null;
  parentInvocationId: string | null;
  rootInvocationId: string;
  handoffDigest: string | null;
  resultDigest: string | null;
  depth: number;
  origin: string;
  state: string;
  placeholderMessageId: string | null;
  errorMessageId: string | null;
  triggerUserId: string | null;
  canceledById: string | null;
  idempotencyKey: string;
  errorMessage: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
};

export async function findInvocationById(invocationId: string): Promise<InvocationRow | null> {
  const rows = await prisma.$queryRaw<InvocationRow[]>`
    SELECT *
    FROM agent_invocations
    WHERE id = ${invocationId}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function findInvocationByIdempotencyKey(idempotencyKey: string): Promise<InvocationRow | null> {
  const rows = await prisma.$queryRaw<InvocationRow[]>`
    SELECT *
    FROM agent_invocations
    WHERE idempotencyKey = ${idempotencyKey}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function listInvocationsBySourceMessage(sourceMessageId: string): Promise<Array<{ id: string }>> {
  return prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM agent_invocations
    WHERE sourceMessageId = ${sourceMessageId}
  `;
}

export async function insertInvocationRow(input: InvocationRow): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO agent_invocations (
      id, threadId, agentUserId, sourceMessageId, providerSessionId, collaborationId, parentInvocationId, rootInvocationId,
      handoffDigest, resultDigest, depth, origin, state, placeholderMessageId, errorMessageId, triggerUserId, canceledById,
      idempotencyKey, errorMessage, createdAt, startedAt, finishedAt
    )
    VALUES (
      ${input.id},
      ${input.threadId},
      ${input.agentUserId},
      ${input.sourceMessageId},
      ${input.providerSessionId},
      ${input.collaborationId},
      ${input.parentInvocationId},
      ${input.rootInvocationId},
      ${input.handoffDigest},
      ${input.resultDigest},
      ${input.depth},
      ${input.origin},
      ${input.state},
      ${input.placeholderMessageId},
      ${input.errorMessageId},
      ${input.triggerUserId},
      ${input.canceledById},
      ${input.idempotencyKey},
      ${input.errorMessage},
      ${input.createdAt},
      ${input.startedAt},
      ${input.finishedAt}
    )
  `;
}

export async function updateInvocationRow(
  invocationId: string,
  input: Partial<Pick<InvocationRow, 'state' | 'placeholderMessageId' | 'errorMessageId' | 'triggerUserId' | 'canceledById' | 'errorMessage' | 'handoffDigest' | 'resultDigest' | 'startedAt' | 'finishedAt' | 'rootInvocationId' | 'depth' | 'origin'>>,
): Promise<void> {
  await prisma.$executeRaw`
    UPDATE agent_invocations
    SET
      state = COALESCE(${input.state}, state),
      placeholderMessageId = COALESCE(${input.placeholderMessageId}, placeholderMessageId),
      errorMessageId = COALESCE(${input.errorMessageId}, errorMessageId),
      triggerUserId = COALESCE(${input.triggerUserId}, triggerUserId),
      canceledById = COALESCE(${input.canceledById}, canceledById),
      errorMessage = COALESCE(${input.errorMessage}, errorMessage),
      handoffDigest = COALESCE(${input.handoffDigest}, handoffDigest),
      resultDigest = COALESCE(${input.resultDigest}, resultDigest),
      startedAt = COALESCE(${input.startedAt}, startedAt),
      finishedAt = COALESCE(${input.finishedAt}, finishedAt),
      rootInvocationId = COALESCE(${input.rootInvocationId}, rootInvocationId),
      depth = COALESCE(${input.depth}, depth),
      origin = COALESCE(${input.origin}, origin)
    WHERE id = ${invocationId}
  `;
}
