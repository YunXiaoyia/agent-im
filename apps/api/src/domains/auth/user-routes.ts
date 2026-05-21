import { FastifyInstance } from 'fastify';
import { prisma } from '../../prisma';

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
        status: u.status,
        createdAt: u.createdAt.toISOString(),
      })),
    });
  });

  app.get('/online', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const users = await prisma.user.findMany({
      where: { status: 'ONLINE' },
      orderBy: { createdAt: 'asc' },
    });
    return reply.send({
      users: users.map((u) => ({
        id: u.id,
        username: u.username,
        nickname: u.nickname,
        type: u.type,
        status: u.status,
        createdAt: u.createdAt.toISOString(),
      })),
    });
  });
}
