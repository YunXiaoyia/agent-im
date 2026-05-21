import { FastifyInstance } from 'fastify';
import { AgentInvocationOrigin, CollaborationTriggerType } from '@agent-im/shared';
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
