import type { FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '../prisma';

export interface AuthUser {
  userId: string;
  username: string;
  type: string;
  isAdmin?: boolean;
}

interface UserAdminRow {
  id: string;
  isAdmin: boolean | number;
}

export async function authenticateRequest(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  try {
    const decoded = (await (request as any).jwtVerify()) as AuthUser;
    (request as any).user = decoded;
  } catch (err) {
    await reply.status(401).send({ error: 'Unauthorized' });
  }
}

export async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const authUser = (request as any).user as AuthUser | undefined;

  if (!authUser?.userId) {
    await reply.status(401).send({ error: 'Unauthorized' });
    return;
  }

  const rows = await prisma.$queryRaw<UserAdminRow[]>`
    SELECT id, isAdmin
    FROM users
    WHERE id = ${authUser.userId}
    LIMIT 1
  `;
  const user = rows[0];

  if (!user || !Boolean(user.isAdmin)) {
    await reply.status(403).send({ error: 'Admin access required' });
    return;
  }

  (request as any).user = {
    ...authUser,
    isAdmin: true,
  };
}
