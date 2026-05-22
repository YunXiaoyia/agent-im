import { FastifyInstance } from 'fastify';
import { AgentInvocationOrigin, CollaborationTaskPriority, CollaborationTriggerType } from '@agent-im/shared';
import type { DispatchTaskMetadata } from '../../services/agent-dispatcher';
import { assertThreadMember } from '../../services/thread-access';
import {
  cancelCollaborationRun,
  createCollaborationRun,
  getCollaborationRun,
  listCollaborationsForThread,
} from '../../services/collaboration-service';

function parseTriggerType(value: unknown): CollaborationTriggerType {
  if (typeof value !== 'string') {
    throw new Error('triggerType is required');
  }
  if (!Object.values(CollaborationTriggerType).includes(value as CollaborationTriggerType)) {
    throw new Error('Invalid triggerType');
  }
  return value as CollaborationTriggerType;
}

function parseTaskMetadata(value: unknown): Record<string, DispatchTaskMetadata> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  const parsed: Record<string, DispatchTaskMetadata> = {};
  for (const [targetAgentId, rawMetadata] of Object.entries(value as Record<string, unknown>)) {
    if (!rawMetadata || typeof rawMetadata !== 'object' || Array.isArray(rawMetadata)) {
      continue;
    }

    const metadata = rawMetadata as Record<string, unknown>;
    const priority = metadata.priority;
    if (priority !== undefined && !Object.values(CollaborationTaskPriority).includes(priority as CollaborationTaskPriority)) {
      throw new Error(`Invalid priority for ${targetAgentId}`);
    }

    parsed[targetAgentId] = {
      targetAgentId,
      role: typeof metadata.role === 'string' ? metadata.role : undefined,
      taskTitle: typeof metadata.taskTitle === 'string' ? metadata.taskTitle : undefined,
      taskPrompt: typeof metadata.taskPrompt === 'string' ? metadata.taskPrompt : undefined,
      priority: priority as DispatchTaskMetadata['priority'],
      dependsOn: Array.isArray(metadata.dependsOn) ? metadata.dependsOn.filter((item): item is string => typeof item === 'string') : [],
    };
  }

  return Object.keys(parsed).length > 0 ? parsed : undefined;
}

function parsePositiveInteger(value: unknown, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }
  const parsed = Math.floor(value);
  return parsed > 0 ? Math.min(parsed, max) : undefined;
}

function parseLoopPolicy(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  return {
    maxIterations: parsePositiveInteger(raw.maxIterations, 100),
    maxDurationMs: parsePositiveInteger(raw.maxDurationMs, 60 * 60 * 1000),
    noProgressLimit: parsePositiveInteger(raw.noProgressLimit, 20),
    humanGateRequired: typeof raw.humanGateRequired === 'boolean' ? raw.humanGateRequired : undefined,
    humanGateReason: typeof raw.humanGateReason === 'string' ? raw.humanGateReason : undefined,
  };
}

export async function threadCollaborationRoutes(app: FastifyInstance) {
  app.post('/:id/collaborations', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { id: threadId } = request.params as any;
    const body = request.body as any;

    const access = await assertThreadMember(threadId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }

    try {
      const result = await createCollaborationRun({
        threadId,
        initiatorId: userId,
        targets: Array.isArray(body.targets) ? body.targets : [],
        question: body.question,
        callbackTo: body.callbackTo,
        context: body.context,
        triggerType: parseTriggerType(body.triggerType),
        searchEvidenceRefs: Array.isArray(body.searchEvidenceRefs) ? body.searchEvidenceRefs : [],
        overrideReason: body.overrideReason,
        idempotencyKey: body.idempotencyKey,
        timeoutMs: typeof body.timeoutMs === 'number' ? body.timeoutMs : undefined,
        taskMetadata: parseTaskMetadata(body.taskMetadata),
        loopPolicy: parseLoopPolicy(body.loopPolicy),
      });

      return reply.status(result.created ? 201 : 200).send({ collaboration: result.collaboration });
    } catch (error: any) {
      const statusCode = error?.statusCode || 400;
      return reply.status(statusCode).send({ error: error?.message || 'Failed to create collaboration' });
    }
  });

  app.get('/:id/collaborations', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { id: threadId } = request.params as any;

    const access = await assertThreadMember(threadId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }

    const collaborations = await listCollaborationsForThread(threadId);
    return reply.send({ collaborations });
  });
}

export async function collaborationRoutes(app: FastifyInstance) {
  app.get('/collaborations/:id', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { id } = request.params as any;

    const collaboration = await getCollaborationRun(id);
    if (!collaboration) {
      return reply.status(404).send({ error: 'Collaboration not found' });
    }

    const access = await assertThreadMember(collaboration.threadId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }

    return reply.send({ collaboration });
  });

  app.get('/collaborations/:id/workroom', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { id } = request.params as any;

    const collaboration = await getCollaborationRun(id);
    if (!collaboration) {
      return reply.status(404).send({ error: 'Collaboration not found' });
    }

    const access = await assertThreadMember(collaboration.threadId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }

    if (!collaboration.workroomThreadId || !collaboration.workroomThread) {
      return reply.status(404).send({ error: 'Workroom not found' });
    }

    return reply.send({
      workroomThread: collaboration.workroomThread,
      collaboration,
    });
  });

  app.post('/collaborations/:id/cancel', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { id } = request.params as any;

    const collaboration = await getCollaborationRun(id);
    if (!collaboration) {
      return reply.status(404).send({ error: 'Collaboration not found' });
    }

    const access = await assertThreadMember(collaboration.threadId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }

    const result = await cancelCollaborationRun(id, userId);
    if (!result) {
      return reply.status(404).send({ error: 'Collaboration not found' });
    }

    return reply.send({ collaboration: result });
  });
}
