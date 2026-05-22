import { FastifyInstance } from 'fastify';
import { Prisma } from '@prisma/client';
import { prisma } from '../../prisma';
import { createAuditLog } from '../../services/audit-log';
import { assertThreadMember } from '../../services/thread-access';

function serializeThread(thread: {
  id: string;
  type: string;
  name: string | null;
  createdAt: Date;
  updatedAt: Date;
  parentThreadId?: string | null;
  collaborationId?: string | null;
  members: Array<{
    id: string;
    threadId: string;
    userId: string;
    joinedAt: Date;
    user: {
      id: string;
      username: string;
      nickname: string | null;
      type: string;
      status: string;
      createdAt: Date;
    };
  }>;
}) {
  return {
    id: thread.id,
    type: thread.type,
    name: thread.name,
    parentThreadId: thread.parentThreadId ?? null,
    collaborationId: thread.collaborationId ?? null,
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
  };
}

async function getWorkroomLinks(threadIds: string[]) {
  if (threadIds.length === 0) {
    return new Map<string, { parentThreadId: string; collaborationId: string }>();
  }

  const rows = await prisma.$queryRaw<Array<{ id: string; threadId: string; workroomThreadId: string }>>(
    Prisma.sql`
      SELECT id, threadId, workroomThreadId
      FROM collaboration_runs
      WHERE workroomThreadId IN (${Prisma.join(threadIds)})
    `
  );
  return new Map(
    rows.map((row) => [
      row.workroomThreadId,
      {
        parentThreadId: row.threadId,
        collaborationId: row.id,
      },
    ])
  );
}

export async function threadRoutes(app: FastifyInstance) {
  // Create thread
  app.post('/', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { type, name, memberIds, defaultPmId } = request.body as any;

    if (!type || !['DIRECT', 'GROUP', 'WORKROOM'].includes(type)) {
      return reply.status(400).send({ error: 'Invalid thread type' });
    }

    if (type === 'WORKROOM') {
      return reply.status(400).send({ error: 'Workroom threads are created by collaboration runs' });
    }

    const requestedMemberIds = Array.isArray(memberIds) ? memberIds : [];
    const allMemberIds = Array.from(new Set([userId, ...requestedMemberIds, ...(defaultPmId ? [defaultPmId] : [])]));
    const existingUsers = await prisma.user.findMany({
      where: { id: { in: allMemberIds } },
      include: { agentConfig: true },
    });

    if (existingUsers.length !== allMemberIds.length) {
      return reply.status(400).send({ error: 'One or more memberIds are invalid' });
    }

    if (defaultPmId) {
      const pmUser = existingUsers.find((user) => user.id === defaultPmId);
      if (!pmUser || pmUser.type !== 'AGENT' || pmUser.agentConfig?.role !== 'PM') {
        return reply.status(400).send({ error: 'defaultPmId must be a PM agent' });
      }
    }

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
      thread: serializeThread(thread),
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
    const workroomLinks = await getWorkroomLinks(threads.map((thread) => thread.id));

    return reply.send({
      threads: threads.map((t) => {
        const workroomLink = workroomLinks.get(t.id);
        return {
        id: t.id,
        type: t.type,
        name: t.name,
        parentThreadId: workroomLink?.parentThreadId ?? null,
        collaborationId: workroomLink?.collaborationId ?? null,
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
        };
      }),
    });
  });

  // Get thread detail
  app.get('/:id', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { id } = request.params as any;

    const access = await assertThreadMember(id, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }
    const thread = access.thread;

    const workroomLink = (await getWorkroomLinks([thread.id])).get(thread.id);
    return reply.send({
      thread: serializeThread({
        ...thread,
        parentThreadId: workroomLink?.parentThreadId ?? null,
        collaborationId: workroomLink?.collaborationId ?? null,
      }),
    });
  });

  app.patch('/:id', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const actorId = (request as any).user.userId;
    const { id: threadId } = request.params as any;
    const { name } = request.body as any;

    const access = await assertThreadMember(threadId, actorId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }

    if (access.thread.type !== 'GROUP') {
      return reply.status(400).send({ error: 'Only group threads can be renamed' });
    }

    if (typeof name !== 'string' || name.trim().length === 0 || name.trim().length > 80) {
      return reply.status(400).send({ error: 'Group name must be 1-80 characters' });
    }

    const thread = await prisma.thread.update({
      where: { id: threadId },
      data: { name: name.trim() },
      include: {
        members: {
          include: { user: true },
        },
      },
    });

    await createAuditLog({
      actorId,
      action: 'thread.rename',
      targetType: 'THREAD',
      targetId: threadId,
      threadId,
      metadata: { name: thread.name },
    });

    return reply.send({ thread: serializeThread(thread) });
  });

  app.delete('/:id', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const actorId = (request as any).user.userId;
    const { id: threadId } = request.params as any;

    const access = await assertThreadMember(threadId, actorId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }

    await prisma.threadMember.deleteMany({
      where: { threadId, userId: actorId },
    });

    const remainingMembers = await prisma.threadMember.count({ where: { threadId } });
    if (remainingMembers === 0) {
      await prisma.thread.delete({ where: { id: threadId } });
    }

    await createAuditLog({
      actorId,
      action: 'thread.hide',
      targetType: 'THREAD',
      targetId: threadId,
      threadId,
      metadata: { deletedThread: remainingMembers === 0 },
    });

    return reply.status(204).send();
  });

  app.post('/:id/members', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const actorId = (request as any).user.userId;
    const { id: threadId } = request.params as any;
    const { memberIds } = request.body as any;

    if (!Array.isArray(memberIds) || memberIds.length === 0) {
      return reply.status(400).send({ error: 'memberIds is required' });
    }

    const access = await assertThreadMember(threadId, actorId);
    if (!access.ok) {
      await createAuditLog({
        actorId,
        action: 'thread.member.invite',
        targetType: 'THREAD',
        targetId: threadId,
        threadId,
        success: false,
        metadata: { reason: access.error, memberIds },
      });
      return reply.status(access.statusCode).send({ error: access.error });
    }

    const uniqueMemberIds = Array.from(new Set(memberIds as string[]));
    const users = await prisma.user.findMany({
      where: { id: { in: uniqueMemberIds } },
      select: { id: true },
    });

    if (users.length !== uniqueMemberIds.length) {
      await createAuditLog({
        actorId,
        action: 'thread.member.invite',
        targetType: 'THREAD',
        targetId: threadId,
        threadId,
        success: false,
        metadata: { reason: 'invalid-member', memberIds: uniqueMemberIds },
      });
      return reply.status(400).send({ error: 'One or more memberIds are invalid' });
    }

    for (const memberId of uniqueMemberIds) {
      const existingMember = await prisma.threadMember.findUnique({
        where: { threadId_userId: { threadId, userId: memberId } },
      });
      if (!existingMember) {
        await prisma.threadMember.create({
          data: { threadId, userId: memberId },
        });
      }
    }

    const updatedThread = await prisma.thread.findUnique({
      where: { id: threadId },
      include: {
        members: {
          include: { user: true },
        },
      },
    });

    await createAuditLog({
      actorId,
      action: 'thread.member.invite',
      targetType: 'THREAD',
      targetId: threadId,
      threadId,
      metadata: { memberIds: uniqueMemberIds },
    });

    return reply.status(200).send({
      members: updatedThread?.members.map((member) => ({
        id: member.id,
        threadId: member.threadId,
        userId: member.userId,
        user: {
          id: member.user.id,
          username: member.user.username,
          nickname: member.user.nickname,
          type: member.user.type,
          status: member.user.status,
          createdAt: member.user.createdAt.toISOString(),
        },
        joinedAt: member.joinedAt.toISOString(),
      })) || [],
    });
  });
}
