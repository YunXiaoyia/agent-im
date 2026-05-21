import { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { prisma } from '../../prisma';

export async function authRoutes(app: FastifyInstance) {
  app.post('/register', async (request, reply) => {
    const { username, password, nickname } = request.body as any;
    if (!username || !password) {
      return reply.status(400).send({ error: 'Username and password are required' });
    }

    const existing = await prisma.user.findUnique({ where: { username } });
    if (existing) {
      return reply.status(409).send({ error: 'Username already exists' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        username,
        password: passwordHash,
        nickname: nickname || null,
        type: 'HUMAN',
      },
    });

    const token = app.jwt.sign({ userId: user.id, username: user.username, type: user.type });
    const authToken = app.jwt.sign({ userId: user.id, username: user.username, type: user.type });
    return reply.send({
      token: authToken,
      user: {
        id: user.id,
        username: user.username,
        nickname: user.nickname,
        type: user.type,
        status: user.status,
        createdAt: user.createdAt.toISOString(),
      },
    });
  });

  app.post('/login', async (request, reply) => {
    const { username, password } = request.body as any;
    if (!username || !password) {
      return reply.status(400).send({ error: 'Username and password are required' });
    }

    const user = await prisma.user.findUnique({ where: { username } });
    if (!user || !user.password) {
      return reply.status(401).send({ error: 'Invalid credentials' });
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      return reply.status(401).send({ error: 'Invalid credentials' });
    }

    const token = app.jwt.sign({ userId: user.id, username: user.username, type: user.type });
    return reply.send({
      token,
      user: {
        id: user.id,
        username: user.username,
        nickname: user.nickname,
        type: user.type,
        status: user.status,
        createdAt: user.createdAt.toISOString(),
      },
    });
  });

  app.get('/me', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return reply.status(404).send({ error: 'User not found' });
    }
    return reply.send({
      user: {
        id: user.id,
        username: user.username,
        nickname: user.nickname,
        type: user.type,
        status: user.status,
        createdAt: user.createdAt.toISOString(),
      },
    });
  });
}
