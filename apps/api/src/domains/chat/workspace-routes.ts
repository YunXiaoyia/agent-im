import { FastifyInstance } from 'fastify';
import {
  executeWorkspaceCommand,
  getRunWorkspace,
  readWorkspaceFile,
  WorkspaceAccessError,
  writeWorkspaceFile,
} from '../../services/run-workspace';
import { assertThreadMember } from '../../services/thread-access';
import { WorkspaceFileOperation } from '@agent-im/shared';

async function assertWorkspaceAccess(workspaceId: string, userId: string) {
  const workspace = await getRunWorkspace(workspaceId);
  if (!workspace) {
    return { ok: false as const, statusCode: 404, error: 'Run workspace not found', workspace: null };
  }
  const access = await assertThreadMember(workspace.threadId, userId);
  if (!access.ok) {
    return { ok: false as const, statusCode: access.statusCode, error: access.error, workspace: null };
  }
  return { ok: true as const, workspace };
}

function workspaceError(reply: any, error: any) {
  const statusCode = error instanceof WorkspaceAccessError ? error.statusCode : 500;
  return reply.status(statusCode).send({
    error: error?.message || 'Workspace operation failed',
    code: error instanceof WorkspaceAccessError ? error.code : 'WORKSPACE_ERROR',
  });
}

export async function workspaceRoutes(app: FastifyInstance) {
  app.get('/workspaces/:workspaceId', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { workspaceId } = request.params as any;
    const access = await assertWorkspaceAccess(workspaceId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }
    return reply.send({ workspace: access.workspace });
  });

  app.get('/workspaces/:workspaceId/files', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { workspaceId } = request.params as any;
    const { path, agentUserId } = request.query as any;
    const access = await assertWorkspaceAccess(workspaceId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }
    if (typeof path !== 'string') {
      return reply.status(400).send({ error: 'path is required' });
    }
    try {
      const file = await readWorkspaceFile({
        workspaceId,
        actorId: userId,
        agentUserId: typeof agentUserId === 'string' ? agentUserId : userId,
        path,
      });
      return reply.send({ file });
    } catch (error: any) {
      return workspaceError(reply, error);
    }
  });

  app.post('/workspaces/:workspaceId/files', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { workspaceId } = request.params as any;
    const body = request.body as any;
    const access = await assertWorkspaceAccess(workspaceId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }
    if (typeof body?.path !== 'string' || typeof body?.content !== 'string') {
      return reply.status(400).send({ error: 'path and content are required' });
    }
    try {
      const event = await writeWorkspaceFile({
        workspaceId,
        actorId: userId,
        agentUserId: typeof body.agentUserId === 'string' ? body.agentUserId : userId,
        invocationId: typeof body.invocationId === 'string' ? body.invocationId : null,
        participantId: typeof body.participantId === 'string' ? body.participantId : null,
        path: body.path,
        content: body.content,
        contentType: typeof body.contentType === 'string' ? body.contentType : 'text/plain',
        operation: WorkspaceFileOperation.UPDATE,
        metadata: body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata) ? body.metadata : null,
      });
      return reply.status(201).send({ event });
    } catch (error: any) {
      return workspaceError(reply, error);
    }
  });

  app.post('/workspaces/:workspaceId/executions', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { workspaceId } = request.params as any;
    const body = request.body as any;
    const access = await assertWorkspaceAccess(workspaceId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }
    if (typeof body?.agentUserId !== 'string' || typeof body?.command !== 'string') {
      return reply.status(400).send({ error: 'agentUserId and command are required' });
    }
    try {
      const result = await executeWorkspaceCommand({
        workspaceId,
        agentUserId: body.agentUserId,
        invocationId: typeof body.invocationId === 'string' ? body.invocationId : null,
        participantId: typeof body.participantId === 'string' ? body.participantId : null,
        command: body.command,
        args: Array.isArray(body.args) ? body.args.map((item: unknown) => String(item)) : [],
        cwd: typeof body.cwd === 'string' ? body.cwd : undefined,
        timeoutMs: typeof body.timeoutMs === 'number' ? body.timeoutMs : undefined,
      });
      return reply.status(201).send(result);
    } catch (error: any) {
      return workspaceError(reply, error);
    }
  });
}
