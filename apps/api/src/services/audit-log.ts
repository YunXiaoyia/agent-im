import { randomUUID } from 'crypto';
import { prisma } from '../prisma';

export interface AuditLogInput {
  actorId?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  threadId?: string | null;
  success?: boolean;
  metadata?: Record<string, unknown> | null;
}

export async function createAuditLog(input: AuditLogInput): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO audit_logs (id, actorId, action, targetType, targetId, threadId, success, metadata, createdAt)
    VALUES (
      ${randomUUID()},
      ${input.actorId || null},
      ${input.action},
      ${input.targetType},
      ${input.targetId || null},
      ${input.threadId || null},
      ${input.success ?? true},
      ${input.metadata ? JSON.stringify(input.metadata) : null},
      ${new Date()}
    )
  `;
}
