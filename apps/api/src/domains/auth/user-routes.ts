import { FastifyInstance } from 'fastify';
import { UserStatus } from '@agent-im/shared';
import bcrypt from 'bcryptjs';
import { prisma } from '../../prisma';
import { presenceRegistry, resolvePresenceStatus } from '../../services/presence';

function serializeUser(user: {
  id: string;
  username: string;
  nickname: string | null;
  type: string;
  createdAt: Date;
  status: string;
}) {
  return {
    id: user.id,
    username: user.username,
    nickname: user.nickname,
    type: user.type,
    status: resolvePresenceStatus(user),
    createdAt: user.createdAt.toISOString(),
  };
}

export async function userRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const { search } = request.query as any;
    const users = await prisma.user.findMany({
      where: {
        type: { not: 'SYSTEM' },
        ...(search
          ? {
              OR: [
                { username: { contains: search as string } },
                { nickname: { contains: search as string } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
    return reply.send({
      users: users.map(serializeUser),
    });
  });

  app.patch('/me', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const authUser = (request as any).user;
    const { nickname, currentPassword, newPassword } = request.body as any;

    if (nickname !== undefined && typeof nickname !== 'string') {
      return reply.status(400).send({ error: 'Nickname must be a string' });
    }

    if (newPassword !== undefined) {
      if (typeof newPassword !== 'string' || newPassword.length < 6) {
        return reply.status(400).send({ error: 'New password must be at least 6 characters' });
      }

      if (!currentPassword || typeof currentPassword !== 'string') {
        return reply.status(400).send({ error: 'Current password is required' });
      }
    }

    if (nickname === undefined && newPassword === undefined) {
      return reply.status(400).send({ error: 'No profile changes provided' });
    }

    const user = await prisma.user.findUnique({ where: { id: authUser.userId } });
    if (!user) {
      return reply.status(404).send({ error: 'User not found' });
    }

    const updateData: { nickname?: string | null; password?: string } = {};

    if (nickname !== undefined) {
      const trimmedNickname = nickname.trim();
      updateData.nickname = trimmedNickname.length > 0 ? trimmedNickname : null;
    }

    if (newPassword !== undefined) {
      if (!user.password) {
        return reply.status(400).send({ error: 'This account cannot change password' });
      }

      const valid = await bcrypt.compare(currentPassword, user.password);
      if (!valid) {
        return reply.status(401).send({ error: 'Current password is incorrect' });
      }

      updateData.password = await bcrypt.hash(newPassword, 10);
    }

    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: updateData,
    });

    return reply.send({ user: serializeUser(updatedUser) });
  });

  app.get('/online', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const onlineUserIds = presenceRegistry.getOnlineUserIds();
    const users = await prisma.user.findMany({
      where: {
        type: { not: 'SYSTEM' },
        OR: [{ id: { in: onlineUserIds } }, { type: 'AGENT', status: UserStatus.ONLINE }],
      },
      orderBy: { createdAt: 'asc' },
    });
    return reply.send({
      users: users.map((u) => ({
        id: u.id,
        username: u.username,
        nickname: u.nickname,
        type: u.type,
        status: resolvePresenceStatus(u),
        createdAt: u.createdAt.toISOString(),
      })),
    });
  });
}
