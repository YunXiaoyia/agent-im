import { FastifyInstance } from 'fastify';
import { prisma } from '../../prisma';
import { parseMentions, dispatchAgents } from '../../services/agent-dispatcher';
import { createAuditLog } from '../../services/audit-log';
import { assertThreadMember } from '../../services/thread-access';

export async function messageRoutes(app: FastifyInstance) {
  // Send message
  app.post('/:id/messages', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { id: threadId } = request.params as any;
    const { content, mentions } = request.body as any;

    if (!content || typeof content !== 'string') {
      return reply.status(400).send({ error: 'Content is required' });
    }

    const access = await assertThreadMember(threadId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }

    const message = await prisma.message.create({
      data: {
        threadId,
        senderId: userId,
        content,
        mentions: mentions ? JSON.stringify(mentions) : null,
      },
      include: {
        sender: true,
      },
    });

    // Update thread updatedAt
    await prisma.thread.update({
      where: { id: threadId },
      data: { updatedAt: new Date() },
    });

    // Parse mentions and dispatch agents asynchronously (do not block response)
    const allMentions = await parseMentions(content, mentions || []);
    if (allMentions.length > 0) {
      dispatchAgents({
        threadId,
        senderId: userId,
        content,
        mentions: allMentions,
      }).then(async (result) => {
        if (result.skippedAgents.length > 0) {
          await createAuditLog({
            actorId: userId,
            action: 'message.mention.dispatch',
            targetType: 'THREAD',
            targetId: threadId,
            threadId,
            success: false,
            metadata: { skippedAgents: result.skippedAgents },
          });
        }
      }).catch((err) => {
        console.error('[REST] Agent dispatch error', err);
      });
    }

    return reply.status(201).send({
      message: {
        id: message.id,
        threadId: message.threadId,
        senderId: message.senderId,
        sender: {
          id: message.sender.id,
          username: message.sender.username,
          nickname: message.sender.nickname,
          type: message.sender.type,
          status: message.sender.status,
          createdAt: message.sender.createdAt.toISOString(),
        },
        type: message.type,
        content: message.content,
        mentions: mentions || [],
        createdAt: message.createdAt.toISOString(),
      },
    });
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
    const items = hasMore ? messages.slice(0, take) : messages;

    return reply.send({
      messages: items.map((m) => ({
        id: m.id,
        threadId: m.threadId,
        senderId: m.senderId,
        sender: {
          id: m.sender.id,
          username: m.sender.username,
          nickname: m.sender.nickname,
          type: m.sender.type,
          status: m.sender.status,
          createdAt: m.sender.createdAt.toISOString(),
        },
        type: m.type,
        content: m.content,
        mentions: m.mentions ? JSON.parse(m.mentions) : [],
        createdAt: m.createdAt.toISOString(),
      })),
      nextCursor: hasMore ? items[items.length - 1].id : null,
    });
  });
}
