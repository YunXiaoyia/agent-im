import { FastifyInstance } from 'fastify';
import { UserStatus } from '@agent-im/shared';
import { prisma } from '../../prisma';
import { presenceRegistry, resolvePresenceStatus } from '../../services/presence';

export async function userRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const { search } = request.query as any;
    const users = await prisma.user.findMany({
      where: search
        ? {
            OR: [
              { username: { contains: search as string } },
              { nickname: { contains: search as string } },
            ],
          }
        : undefined,
      orderBy: { createdAt: 'asc' },
    });
    return reply.send({
      users: users.map((u) => ({
        id: u.id,
        username: u.username,
        nickname: u.nickname,
        type: u.type,
        status: resolvePresenceStatus(u.id),
        createdAt: u.createdAt.toISOString(),
      })),
    });
  });

  app.get('/online', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const onlineUserIds = presenceRegistry.getOnlineUserIds();
    if (onlineUserIds.length === 0) {
      return reply.send({ users: [] });
    }

    const users = await prisma.user.findMany({
      where: { id: { in: onlineUserIds } },
      orderBy: { createdAt: 'asc' },
    });
    return reply.send({
      users: users.map((u) => ({
        id: u.id,
        username: u.username,
        nickname: u.nickname,
        type: u.type,
        status: UserStatus.ONLINE,
        createdAt: u.createdAt.toISOString(),
      })),
    });
  });
}
