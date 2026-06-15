import './env';
import { PrismaClient, type Prisma } from '@prisma/client';

const prismaLogLevels: Prisma.PrismaClientOptions['log'] =
  process.env.PRISMA_QUERY_LOG === 'true' ? ['query', 'error', 'warn'] : ['error', 'warn'];

export const prisma = new PrismaClient({
  log: prismaLogLevels,
});
