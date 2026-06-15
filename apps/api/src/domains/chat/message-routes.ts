import { FastifyInstance } from 'fastify';
import { prisma } from '../../prisma';
import { AgentInvocationOrigin } from '@agent-im/shared';
import { cancelInvocation, getInvocation, sendUserMessage } from '../../services/agent-dispatcher';
import { createAuditLog } from '../../services/audit-log';
import { assertThreadMember } from '../../services/thread-access';
import { buildMessageDto } from '../../services/chat-messages';
import { listArtifactsForMessages } from '../../services/artifacts';

export async function messageRoutes(app: FastifyInstance) {
  // Send message
  app.post('/:id/messages', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { id: threadId } = request.params as any;
    const { content, mentions, clientRequestId } = request.body as any;

    if (!content || typeof content !== 'string') {
      return reply.status(400).send({ error: 'Content is required' });
    }

    const explicitMentions = Array.isArray(mentions) ? Array.from(new Set(mentions as string[])) : [];

    const access = await assertThreadMember(threadId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }

    if (explicitMentions.length > 0) {
      const mentionedUsers = await prisma.user.findMany({
        where: { id: { in: explicitMentions } },
        select: { id: true, type: true },
      });
      const mentionedUserIds = new Set(mentionedUsers.map((user) => user.id));
      const agentMentionIds = new Set(mentionedUsers.filter((user) => user.type === 'AGENT').map((user) => user.id));
      const memberRows = await prisma.threadMember.findMany({
        where: {
          threadId,
          userId: { in: explicitMentions },
        },
        select: { userId: true },
      });
      const memberIds = new Set(memberRows.map((member) => member.userId));
      const invalidMentions = explicitMentions.filter((mentionId) => !mentionedUserIds.has(mentionId) || (!memberIds.has(mentionId) && !agentMentionIds.has(mentionId)));

      if (invalidMentions.length > 0) {
        return reply.status(400).send({ error: 'Mentions must be members of the thread' });
      }
    }

    const result = await sendUserMessage({
      threadId,
      senderId: userId,
      content,
      explicitMentions,
      requestKey: clientRequestId || null,
      origin: AgentInvocationOrigin.REST,
    });

    if (result.dispatch.skippedAgents.length > 0) {
      await createAuditLog({
        actorId: userId,
        action: 'message.mention.dispatch',
        targetType: 'THREAD',
        targetId: threadId,
        threadId,
        success: false,
        metadata: { skippedAgents: result.dispatch.skippedAgents },
      });
    }

    return reply.status(201).send({
      message: result.message,
      invocationIds: result.dispatch.invocationIds,
      requestKey: result.requestKey,
    });
  });

  app.get('/invocations/:invocationId', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { invocationId } = request.params as any;

    const invocation = await getInvocation(invocationId);
    if (!invocation) {
      return reply.status(404).send({ error: 'Invocation not found' });
    }

    const access = await assertThreadMember(invocation.threadId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }

    return reply.send({ invocation });
  });

  app.post('/invocations/:invocationId/cancel', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { invocationId } = request.params as any;

    const invocation = await getInvocation(invocationId);
    if (!invocation) {
      return reply.status(404).send({ error: 'Invocation not found' });
    }

    const access = await assertThreadMember(invocation.threadId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }

    const result = await cancelInvocation(invocationId, userId);
    if (!result.ok) {
      return reply.status(result.statusCode).send({ error: result.error });
    }

    await createAuditLog({
      actorId: userId,
      action: 'invocation.cancel',
      targetType: 'INVOCATION',
      targetId: invocationId,
      threadId: invocation.threadId,
      metadata: { state: result.invocation?.state },
    });

    return reply.send({ invocation: result.invocation });
  });

  // Get message history with cursor pagination
  app.get('/:id/messages', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { id: threadId } = request.params as any;
    const { cursor, limit = '20' } = request.query as any;

    const access = await assertThreadMember(threadId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }

    const take = Math.min(parseInt(limit as string, 10) || 20, 100);

    const messages = await prisma.message.findMany({
      where: { threadId },
      orderBy: { createdAt: 'desc' },
      take: take + 1,
      cursor: cursor ? { id: cursor as string } : undefined,
      skip: cursor ? 1 : 0,
      include: { sender: true },
    });

    const hasMore = messages.length > take;
    const items = (hasMore ? messages.slice(0, take) : messages).reverse();
    const artifactMap = await listArtifactsForMessages(items.map((message) => message.id));

    return reply.send({
      messages: items.map((message) => buildMessageDto({ ...message, artifacts: artifactMap[message.id] || [] })),
      nextCursor: hasMore ? messages[take - 1].id : null,
    });
  });
}
