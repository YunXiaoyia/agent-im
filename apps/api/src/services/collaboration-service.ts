import { randomUUID } from 'crypto';
import {
  AgentInvocationOrigin,
  AgentInvocationState,
  CollaborationParticipantState,
  CollaborationRunState,
  CollaborationTriggerType,
  type CollaborationRunDTO,
  type CollaborationTriggerType as CollaborationTriggerTypeType,
} from '@agent-im/shared';
import { prisma } from '../prisma';
import { createAuditLog } from './audit-log';
import { createSystemMessage } from './chat-messages';
import { createInvocationRecord, dispatchSingleInvocation, cancelInvocation, getInvocation } from './agent-dispatcher';
import { registerInvocationFinalizedHandler } from './invocation-observer';
import { getSocketServer } from '../websocket';
import {
  findCollaborationParticipantByInvocationId,
  findCollaborationRunById,
  findCollaborationRunByKey,
  insertCollaborationParticipant,
  insertCollaborationRun,
  listCollaborationParticipantsByRunId,
  listCollaborationRunsByThread,
  updateCollaborationParticipant,
  updateCollaborationRun,
} from './collaboration-repo';
import { findInvocationById } from './invocation-repo';

type ParticipantWithUser = {
  id: string;
  collaborationId: string;
  targetUserId: string;
  invocationId: string | null;
  state: string;
  errorMessage: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  targetUser: {
    id: string;
    username: string;
    nickname: string | null;
    type: string;
    status: string;
    createdAt: Date;
  };
  invocation: ReturnType<typeof normalizeInvocation> | null;
};

type CollaborationRow = {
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
  participants: ParticipantWithUser[];
};

export interface CollaborationStartInput {
  threadId: string;
  initiatorId: string;
  targets: string[];
  question: string;
  callbackTo: string;
  context?: string;
  triggerType: CollaborationTriggerTypeType;
  searchEvidenceRefs?: string[];
  overrideReason?: string;
  idempotencyKey?: string;
  timeoutMs?: number;
}

export interface CollaborationStartResult {
  collaboration: CollaborationRunDTO;
  created: boolean;
}

const collaborationTimeouts = new Map<string, NodeJS.Timeout>();

function createCollaborationError(message: string, statusCode = 400, code = 'BAD_REQUEST') {
  const error = new Error(message) as Error & { statusCode?: number; code?: string };
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function normalizeSearchEvidenceRefs(value?: string[]): string[] {
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

function requireEvidenceOverride(triggerType: CollaborationTriggerTypeType, searchEvidenceRefs: string[], overrideReason?: string) {
  if (
    [CollaborationTriggerType.HIGH_IMPACT, CollaborationTriggerType.CROSS_DOMAIN, CollaborationTriggerType.UNCERTAIN, CollaborationTriggerType.INFO_GAP].includes(
      triggerType as CollaborationTriggerType
    ) &&
    searchEvidenceRefs.length === 0 &&
    !overrideReason
  ) {
    throw createCollaborationError('searchEvidenceRefs or overrideReason is required for this triggerType', 400, 'MISSING_EVIDENCE');
  }
}

function normalizeInvocation(invocation: any) {
  if (!invocation) {
    return null;
  }

  return {
    id: invocation.id,
    threadId: invocation.threadId,
    agentUserId: invocation.agentUserId,
    sourceMessageId: invocation.sourceMessageId,
    providerSessionId: invocation.providerSessionId ?? null,
    collaborationId: invocation.collaborationId ?? null,
    parentInvocationId: invocation.parentInvocationId,
    rootInvocationId: invocation.rootInvocationId,
    depth: invocation.depth,
    origin: invocation.origin,
    state: invocation.state,
    placeholderMessageId: invocation.placeholderMessageId,
    errorMessageId: invocation.errorMessageId,
    triggerUserId: invocation.triggerUserId,
    canceledById: invocation.canceledById,
    errorMessage: invocation.errorMessage,
    createdAt: invocation.createdAt.toISOString(),
    startedAt: invocation.startedAt?.toISOString() ?? null,
    finishedAt: invocation.finishedAt?.toISOString() ?? null,
  };
}

function toDto(run: CollaborationRow): CollaborationRunDTO {
  return {
    id: run.id,
    threadId: run.threadId,
    initiatorId: run.initiatorId,
    callbackToId: run.callbackToId,
    question: run.question,
    context: run.context,
    triggerType: run.triggerType as CollaborationTriggerType,
    searchEvidenceRefs: run.searchEvidenceRefs ? JSON.parse(run.searchEvidenceRefs) : [],
    overrideReason: run.overrideReason,
    idempotencyKey: run.idempotencyKey,
    timeoutMs: run.timeoutMs,
    state: run.state as CollaborationRunState,
    errorMessage: run.errorMessage,
    canceledById: run.canceledById,
    createdAt: run.createdAt.toISOString(),
    startedAt: run.startedAt?.toISOString() ?? null,
    finishedAt: run.finishedAt?.toISOString() ?? null,
    canceledAt: run.canceledAt?.toISOString() ?? null,
    participants: run.participants.map((participant) => ({
      id: participant.id,
      collaborationId: participant.collaborationId,
      targetUserId: participant.targetUserId,
      state: participant.state as CollaborationParticipantState,
      errorMessage: participant.errorMessage,
      createdAt: participant.createdAt.toISOString(),
      startedAt: participant.startedAt?.toISOString() ?? null,
      finishedAt: participant.finishedAt?.toISOString() ?? null,
      targetUser: {
        id: participant.targetUser.id,
        username: participant.targetUser.username,
        nickname: participant.targetUser.nickname,
        type: participant.targetUser.type as any,
        status: participant.targetUser.status as any,
        createdAt: participant.targetUser.createdAt.toISOString(),
      },
      invocation: participant.invocation,
    })),
  };
}

function emitCollaborationUpdate(collaboration: CollaborationRunDTO): void {
  getSocketServer()?.to(`thread:${collaboration.threadId}`).emit('collaboration:update', { collaboration });
}

async function loadCollaboration(collaborationId: string): Promise<CollaborationRow | null> {
  const run = await findCollaborationRunById(collaborationId);
  if (!run) {
    return null;
  }

  const participants = await listCollaborationParticipantsByRunId(collaborationId);
  const participantsWithUsers: ParticipantWithUser[] = [];
  for (const participant of participants) {
    const targetUser = await prisma.user.findUnique({ where: { id: participant.targetUserId } });
    if (!targetUser) {
      continue;
    }
    const invocation = participant.invocationId ? normalizeInvocation(await findInvocationById(participant.invocationId)) : null;
    participantsWithUsers.push({
      ...participant,
      targetUser: {
        id: targetUser.id,
        username: targetUser.username,
        nickname: targetUser.nickname,
        type: targetUser.type,
        status: targetUser.status,
        createdAt: targetUser.createdAt,
      },
      invocation,
    });
  }

  return { ...run, participants: participantsWithUsers };
}

async function persistParticipantState(participantId: string, state: CollaborationParticipantState, errorMessage?: string | null) {
  await updateCollaborationParticipant(participantId, {
    state,
    errorMessage: errorMessage ?? null,
    startedAt: state === CollaborationParticipantState.RUNNING ? new Date() : undefined,
    finishedAt:
      state === CollaborationParticipantState.COMPLETED ||
      state === CollaborationParticipantState.FAILED ||
      state === CollaborationParticipantState.CANCELED ||
      state === CollaborationParticipantState.TIMED_OUT
        ? new Date()
        : undefined,
  });
}

async function settleCollaboration(collaborationId: string): Promise<CollaborationRunDTO | null> {
  const run = await loadCollaboration(collaborationId);
  if (!run) {
    return null;
  }

  if ([CollaborationRunState.CANCELED, CollaborationRunState.TIMED_OUT, CollaborationRunState.COMPLETED, CollaborationRunState.FAILED, CollaborationRunState.PARTIAL].includes(run.state as CollaborationRunState)) {
    return toDto(run);
  }

  const states = run.participants.map((participant) => participant.state);
  const allTerminal = states.every((state) =>
    [CollaborationParticipantState.COMPLETED, CollaborationParticipantState.FAILED, CollaborationParticipantState.CANCELED, CollaborationParticipantState.TIMED_OUT].includes(
      state as CollaborationParticipantState
    )
  );
  const hasSuccess = states.some((state) => state === CollaborationParticipantState.COMPLETED);
  const hasFailure = states.some((state) =>
    [CollaborationParticipantState.FAILED, CollaborationParticipantState.CANCELED, CollaborationParticipantState.TIMED_OUT].includes(
      state as CollaborationParticipantState
    )
  );

  if (!allTerminal) {
    return toDto(run);
  }

  const nextState =
    hasSuccess && hasFailure
      ? CollaborationRunState.PARTIAL
      : hasSuccess
        ? CollaborationRunState.COMPLETED
        : hasFailure
          ? CollaborationRunState.FAILED
          : CollaborationRunState.FAILED;

  await updateCollaborationRun(collaborationId, {
    state: nextState,
    finishedAt: new Date(),
    errorMessage: nextState === CollaborationRunState.COMPLETED ? null : 'Collaboration finished with partial or failed participant results',
  });

  const timeout = collaborationTimeouts.get(collaborationId);
  if (timeout) {
    clearTimeout(timeout);
    collaborationTimeouts.delete(collaborationId);
  }

  const updated = await loadCollaboration(collaborationId);
  if (!updated) {
    return null;
  }

  const summary = updated.participants
    .map((participant) => `${participant.targetUser.nickname || participant.targetUser.username}: ${participant.state}`)
    .join('; ');
  await createSystemMessage(updated.threadId, `Collaboration ${nextState}: ${summary}`);

  return toDto(updated);
}

async function cancelOutstandingInvocations(runId: string, canceledById: string) {
  const participants = await listCollaborationParticipantsByRunId(runId);
  for (const participant of participants) {
    if (participant.invocationId && (participant.state === 'PENDING' || participant.state === 'RUNNING')) {
      await cancelInvocation(participant.invocationId, canceledById).catch(() => undefined);
    }
  }
}

async function finishFromInvocation(invocationId: string): Promise<void> {
  const invocation = await getInvocation(invocationId);
  if (!invocation?.collaborationId) {
    return;
  }

  const participant = await findCollaborationParticipantByInvocationId(invocationId);
  if (!participant) {
    return;
  }

  const nextState =
    invocation.state === AgentInvocationState.COMPLETED
      ? CollaborationParticipantState.COMPLETED
      : invocation.state === AgentInvocationState.TIMED_OUT
        ? CollaborationParticipantState.TIMED_OUT
        : invocation.state === AgentInvocationState.CANCELED
          ? CollaborationParticipantState.CANCELED
          : CollaborationParticipantState.FAILED;

  await persistParticipantState(participant.id, nextState, invocation.errorMessage);
  const updated = await settleCollaboration(invocation.collaborationId);
  if (updated) {
    emitCollaborationUpdate(updated);
  }
}

registerInvocationFinalizedHandler((invocation) => finishFromInvocation(invocation.id));

export async function createCollaborationRun(input: CollaborationStartInput): Promise<CollaborationStartResult> {
  const targets = Array.from(new Set(input.targets));
  if (targets.length === 0) {
    throw createCollaborationError('targets is required');
  }
  if (targets.length > 3) {
    throw createCollaborationError('targets.length must be <= 3');
  }

  if (!input.question?.trim()) {
    throw createCollaborationError('question is required');
  }

  if (!input.callbackTo) {
    throw createCollaborationError('callbackTo is required');
  }

  if (!Object.values(CollaborationTriggerType).includes(input.triggerType as CollaborationTriggerType)) {
    throw createCollaborationError('Invalid triggerType');
  }

  const searchEvidenceRefs = normalizeSearchEvidenceRefs(input.searchEvidenceRefs);
  requireEvidenceOverride(input.triggerType, searchEvidenceRefs, input.overrideReason);

  const thread = await prisma.thread.findUnique({
    where: { id: input.threadId },
    include: { members: { include: { user: true } } },
  });
  if (!thread) {
    throw createCollaborationError('Thread not found', 404, 'THREAD_NOT_FOUND');
  }

  const memberIds = new Set(thread.members.map((member: { userId: string }) => member.userId));
  if (!memberIds.has(input.callbackTo)) {
    throw createCollaborationError('callbackTo must be a thread member', 403, 'FORBIDDEN');
  }

  for (const target of targets) {
    if (!memberIds.has(target)) {
      throw createCollaborationError(`Target ${target} is not a thread member`, 403, 'FORBIDDEN');
    }
    const targetUser = await prisma.user.findUnique({ where: { id: target } });
    if (!targetUser || targetUser.type !== 'AGENT') {
      throw createCollaborationError(`Target ${target} is not an agent`, 404, 'TARGET_NOT_FOUND');
    }
  }

  const idempotencyKey = input.idempotencyKey?.trim() || randomUUID();
  const existing = await findCollaborationRunByKey(input.threadId, input.initiatorId, idempotencyKey);
  if (existing) {
    const loaded = await loadCollaboration(existing.id);
    if (!loaded) {
      throw createCollaborationError('Failed to load collaboration');
    }
    return { collaboration: toDto(loaded), created: false };
  }

  const anchorMessage = await createSystemMessage(input.threadId, `Collaboration request: ${input.question}`);

  const runId = randomUUID();
  await insertCollaborationRun({
    id: runId,
    threadId: input.threadId,
    initiatorId: input.initiatorId,
    callbackToId: input.callbackTo,
    question: input.question,
    context: input.context || null,
    triggerType: input.triggerType,
    searchEvidenceRefs: searchEvidenceRefs.length > 0 ? JSON.stringify(searchEvidenceRefs) : null,
    overrideReason: input.overrideReason || null,
    idempotencyKey,
    timeoutMs: input.timeoutMs ?? null,
    state: CollaborationRunState.RUNNING,
    errorMessage: null,
    canceledById: null,
    createdAt: new Date(),
    startedAt: new Date(),
    finishedAt: null,
    canceledAt: null,
  });

  for (const targetUserId of targets) {
    const participantId = randomUUID();
    await insertCollaborationParticipant({
      id: participantId,
      collaborationId: runId,
      targetUserId,
      invocationId: null,
      state: CollaborationParticipantState.PENDING,
      errorMessage: null,
      createdAt: new Date(),
      startedAt: null,
      finishedAt: null,
    });

    const invocation = await createInvocationRecord({
      threadId: input.threadId,
      agentUserId: targetUserId,
      sourceMessageId: anchorMessage.message.id,
      collaborationId: runId,
      triggerUserId: input.initiatorId,
      depth: 0,
      origin: AgentInvocationOrigin.COLLABORATION,
    });

    await updateCollaborationParticipant(participantId, {
      invocationId: invocation.invocation.id,
      state: CollaborationParticipantState.RUNNING,
      startedAt: new Date(),
    });

    void dispatchSingleInvocation(invocation.invocation.id);
  }

  const updated = await loadCollaboration(runId);
  if (!updated) {
    throw createCollaborationError('Failed to reload collaboration');
  }

  emitCollaborationUpdate(toDto(updated));

  if (input.timeoutMs && input.timeoutMs > 0) {
    const timeout = setTimeout(async () => {
      await cancelOutstandingInvocations(runId, input.initiatorId);
      const latest = await loadCollaboration(runId);
      if (!latest) {
        return;
      }

      const participantStates = latest.participants.map((participant) => participant.state);
      const hasSuccess = participantStates.some((state) => state === CollaborationParticipantState.COMPLETED);
      const hasFailure = participantStates.some((state) =>
        [CollaborationParticipantState.FAILED, CollaborationParticipantState.CANCELED].includes(state as CollaborationParticipantState)
      );
      const nextState = hasSuccess
        ? CollaborationRunState.PARTIAL
        : hasFailure
          ? CollaborationRunState.FAILED
          : CollaborationRunState.TIMED_OUT;

      await updateCollaborationRun(runId, {
        state: nextState,
        finishedAt: new Date(),
        canceledAt: new Date(),
        errorMessage: nextState === CollaborationRunState.TIMED_OUT ? 'Collaboration timed out' : 'Collaboration finished with partial or failed participant results',
      });

      const updatedLatest = await loadCollaboration(runId);
      if (updatedLatest) {
        emitCollaborationUpdate(toDto(updatedLatest));
      }
    }, input.timeoutMs);
    collaborationTimeouts.set(runId, timeout);
  }

  await createAuditLog({
    actorId: input.initiatorId,
    action: 'collaboration.create',
    targetType: 'COLLABORATION',
    targetId: runId,
    threadId: input.threadId,
    metadata: {
      targets,
      triggerType: input.triggerType,
      searchEvidenceRefs,
      overrideReason: input.overrideReason || null,
    },
  });

  return { collaboration: toDto(updated), created: true };
}

export async function getCollaborationRun(collaborationId: string): Promise<CollaborationRunDTO | null> {
  const collaboration = await loadCollaboration(collaborationId);
  return collaboration ? toDto(collaboration) : null;
}

export async function cancelCollaborationRun(collaborationId: string, canceledById: string): Promise<CollaborationRunDTO | null> {
  const collaboration = await getCollaborationRun(collaborationId);
  if (!collaboration) {
    return null;
  }

  if ([CollaborationRunState.COMPLETED, CollaborationRunState.FAILED, CollaborationRunState.CANCELED, CollaborationRunState.PARTIAL].includes(collaboration.state)) {
    return collaboration;
  }

  const timeout = collaborationTimeouts.get(collaborationId);
  if (timeout) {
    clearTimeout(timeout);
    collaborationTimeouts.delete(collaborationId);
  }

  await updateCollaborationRun(collaborationId, {
    state: CollaborationRunState.CANCELED,
    canceledById,
    canceledAt: new Date(),
    finishedAt: new Date(),
    errorMessage: 'Collaboration canceled',
  });

  await cancelOutstandingInvocations(collaborationId, canceledById);

  const latest = await getCollaborationRun(collaborationId);
  if (latest) {
    emitCollaborationUpdate(latest);
  }

  await createAuditLog({
    actorId: canceledById,
    action: 'collaboration.cancel',
    targetType: 'COLLABORATION',
    targetId: collaborationId,
    threadId: collaboration.threadId,
  });

  return latest;
}

export async function listCollaborationsForThread(threadId: string): Promise<CollaborationRunDTO[]> {
  const runs = await listCollaborationRunsByThread(threadId);
  const result: CollaborationRunDTO[] = [];
  for (const run of runs) {
    const loaded = await loadCollaboration(run.id);
    if (loaded) {
      result.push(toDto(loaded));
    }
  }
  return result;
}
