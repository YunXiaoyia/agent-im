import { FastifyInstance } from 'fastify';
import { prisma } from '../../prisma';

export async function threadRoutes(app: FastifyInstance) {
  // Create thread
  app.post('/', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { type, name, memberIds } = request.body as any;

    if (!type || !['DIRECT', 'GROUP'].includes(type)) {
      return reply.status(400).send({ error: 'Invalid thread type' });
    }

    const allMemberIds = Array.from(new Set([userId, ...(memberIds || [])]));

    // For DIRECT threads, ensure exactly 2 members and no existing direct thread
    if (type === 'DIRECT') {
      if (allMemberIds.length !== 2) {
        return reply.status(400).send({ error: 'Direct thread must have exactly 2 members' });
      }

      const existing = await prisma.thread.findFirst({
        where: {
          type: 'DIRECT',
          members: {
            every: {
              userId: { in: allMemberIds },
            },
          },
        },
        include: { members: true },
      });

      if (existing && existing.members.length === 2) {
        return reply.send({ thread: existing });
      }
    }

    const thread = await prisma.thread.create({
      data: {
        type,
        name: name || null,
        members: {
          create: allMemberIds.map((id: string) => ({ userId: id })),
        },
      },
      include: {
        members: {
          include: { user: true },
        },
      },
    });

    return reply.status(201).send({
      thread: {
        id: thread.id,
        type: thread.type,
        name: thread.name,
        createdAt: thread.createdAt.toISOString(),
        updatedAt: thread.updatedAt.toISOString(),
        members: thread.members.map((m) => ({
          id: m.id,
          threadId: m.threadId,
          userId: m.userId,
          user: {
            id: m.user.id,
            username: m.user.username,
            nickname: m.user.nickname,
            type: m.user.type,
            status: m.user.status,
            createdAt: m.user.createdAt.toISOString(),
          },
          joinedAt: m.joinedAt.toISOString(),
        })),
      },
    });
  });

  // List threads for current user
  app.get('/', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;

    const threads = await prisma.thread.findMany({
      where: {
        members: {
          some: { userId },
        },
      },
      include: {
        members: {
          include: { user: true },
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return reply.send({
      threads: threads.map((t) => ({
        id: t.id,
        type: t.type,
        name: t.name,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
        members: t.members.map((m) => ({
          id: m.id,
          threadId: m.threadId,
          userId: m.userId,
          user: {
            id: m.user.id,
            username: m.user.username,
            nickname: m.user.nickname,
            type: m.user.type,
            status: m.user.status,
            createdAt: m.user.createdAt.toISOString(),
          },
          joinedAt: m.joinedAt.toISOString(),
        })),
        lastMessage: t.messages[0]
          ? {
              id: t.messages[0].id,
              content: t.messages[0].content,
              createdAt: t.messages[0].createdAt.toISOString(),
            }
          : null,
      })),
    });
  });

  // Get thread detail
  app.get('/:id', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { id } = request.params as any;

    const thread = await prisma.thread.findUnique({
      where: { id },
      include: {
        members: {
          include: { user: true },
        },
      },
    });

    if (!thread) {
      return reply.status(404).send({ error: 'Thread not found' });
    }

    const isMember = thread.members.some((m) => m.userId === userId);
    if (!isMember) {
      return reply.status(403).send({ error: 'Not a member of this thread' });
    }

    return reply.send({
      thread: {
        id: thread.id,
        type: thread.type,
        name: thread.name,
        createdAt: thread.createdAt.toISOString(),
        updatedAt: thread.updatedAt.toISOString(),
        members: thread.members.map((m) => ({
          id: m.id,
          threadId: m.threadId,
          userId: m.userId,
          user: {
            id: m.user.id,
            username: m.user.username,
            nickname: m.user.nickname,
            type: m.user.type,
            status: m.user.status,
            createdAt: m.user.createdAt.toISOString(),
          },
          joinedAt: m.joinedAt.toISOString(),
        })),
      },
    });
  });
}
