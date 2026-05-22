import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AgentMessage, AgentService, AgentStatus, ChatContext } from '@agent-im/shared';
import { app } from '../src/index';
import { prisma } from '../src/prisma';
import { agentRegistry } from '../src/services/agent-registry';

const server = app;

async function registerAndLogin(username: string) {
  await server.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: 'testpass', nickname: username },
  });
  const res = await server.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: 'testpass' },
  });
  return JSON.parse(res.payload).token as string;
}

function waitForMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForCondition(predicate: () => Promise<boolean> | boolean, timeoutMs = 8000, intervalMs = 50) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await predicate()) {
      return;
    }
    await waitForMs(intervalMs);
  }
  throw new Error(`Condition not met within ${timeoutMs}ms`);
}

class WorkspaceAwareAgent implements AgentService {
  private status: AgentStatus = { state: 'idle' };
  public contexts: ChatContext[] = [];

  async *invoke(context: ChatContext): AsyncIterable<AgentMessage> {
    this.status = { state: 'busy' };
    this.contexts.push(context);
    yield {
      type: 'text',
      content: [
        `已完成结论：workspace ${context.workspace?.relativePath || context.handoffDigest?.workspace?.relativePath || 'missing'} 可用。`,
        `权限：execute=${context.workspace?.permissions.canExecute}`,
        '```artifact document title="workspace-report"',
        '# workspace report',
        '- run workspace received',
        '```',
      ].join('\n'),
    };
    yield { type: 'done' };
    this.status = { state: 'idle' };
  }

  getStatus(): AgentStatus {
    return this.status;
  }
}

describe('T22 Run workspace permissions and controlled execution', () => {
  let token: string;
  let userId: string;

  beforeAll(async () => {
    token = await registerAndLogin(`workspace_user_${Date.now()}`);
    const me = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    userId = JSON.parse(me.payload).user.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('creates a run workspace, links files to invocation/artifact, and enforces execution policy', async () => {
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: { agentConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    const devAgent = agents.find((agent) => agent.agentConfig?.role === 'DEV');
    const designerAgent = agents.find((agent) => agent.agentConfig?.role === 'DESIGNER');
    if (!devAgent || !designerAgent) throw new Error('DEV or DESIGNER agent not found');

    const devService = new WorkspaceAwareAgent();
    agentRegistry.register(devAgent.id, devService);

    const threadRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${token}` },
      payload: { type: 'GROUP', name: `workspace-${Date.now()}`, memberIds: [devAgent.id, designerAgent.id] },
    });
    expect(threadRes.statusCode).toBe(201);
    const threadId = JSON.parse(threadRes.payload).thread.id as string;

    const createRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        targets: [devAgent.id],
        question: 'Build workspace flow',
        callbackTo: userId,
        triggerType: 'manual',
        taskMetadata: {
          [devAgent.id]: {
            role: 'DEV',
            taskTitle: 'Implement workspace flow',
            taskPrompt: 'Use the run workspace and produce a report artifact.',
            priority: 'HIGH',
          },
        },
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = JSON.parse(createRes.payload).collaboration;
    expect(created.workspace).toMatchObject({
      collaborationId: created.id,
      threadId,
      workroomThreadId: created.workroomThreadId,
      state: 'ACTIVE',
    });
    expect(created.workspace.relativePath).toMatch(new RegExp(`^runs/${threadId}/`));
    expect(created.workspace.files.some((file: any) => file.path === 'pm/plan.md')).toBe(true);
    expect(created.workspace.files.some((file: any) => file.path === `tasks/${devAgent.id}/task.md`)).toBe(true);
    expect(created.participants[0].handoffDigest.workspace.workspaceId).toBe(created.workspace.id);
    expect(created.participants[0].handoffDigest.workspace.permissions.canExecute).toBe(true);

    await waitForCondition(async () => {
      const latest = await server.inject({
        method: 'GET',
        url: `/api/collaborations/${created.id}`,
        headers: { authorization: `Bearer ${token}` },
      });
      const body = JSON.parse(latest.payload);
      return body.collaboration.state === 'COMPLETED';
    });

    expect(devService.contexts[0].workspace?.workspaceId).toBe(created.workspace.id);
    expect(devService.contexts[0].workspace?.permissions.canExecute).toBe(true);

    const latest = await server.inject({
      method: 'GET',
      url: `/api/collaborations/${created.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    const collaboration = JSON.parse(latest.payload).collaboration;
    const workspace = collaboration.workspace;
    expect(workspace.files.some((file: any) => file.path.includes(`agents/${devAgent.id}/output-`))).toBe(true);
    expect(workspace.files.some((file: any) => file.path === 'artifacts/workspace-report-v1.md')).toBe(true);
    expect(workspace.fileEvents.some((event: any) => event.invocationId === collaboration.participants[0].invocation.id)).toBe(true);
    expect(workspace.fileEvents.some((event: any) => event.artifactId && event.artifactVersionId)).toBe(true);

    const fileRes = await server.inject({
      method: 'GET',
      url: `/api/workspaces/${workspace.id}/files?path=pm/plan.md&agentUserId=${devAgent.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(fileRes.statusCode).toBe(200);
    expect(JSON.parse(fileRes.payload).file.content).toContain('Run Workspace Plan');

    const writeRes = await server.inject({
      method: 'POST',
      url: `/api/workspaces/${workspace.id}/files`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        agentUserId: devAgent.id,
        path: `agents/${devAgent.id}/notes.md`,
        content: '# notes',
        contentType: 'text/markdown',
      },
    });
    expect(writeRes.statusCode).toBe(201);

    const execRes = await server.inject({
      method: 'POST',
      url: `/api/workspaces/${workspace.id}/executions`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        agentUserId: devAgent.id,
        command: 'echo',
        args: ['workspace-ok'],
        timeoutMs: 2000,
      },
    });
    expect(execRes.statusCode).toBe(201);
    const execution = JSON.parse(execRes.payload).execution;
    expect(execution.status).toBe('SUCCEEDED');
    expect(execution.stdout).toContain('workspace-ok');
    expect(execution.exitCode).toBe(0);

    const blockedCommand = await server.inject({
      method: 'POST',
      url: `/api/workspaces/${workspace.id}/executions`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        agentUserId: devAgent.id,
        command: 'bash',
        args: ['-lc', 'echo bad'],
      },
    });
    expect(blockedCommand.statusCode).toBe(403);
    expect(JSON.parse(blockedCommand.payload).code).toBe('COMMAND_NOT_ALLOWED');

    const blockedPermission = await server.inject({
      method: 'POST',
      url: `/api/workspaces/${workspace.id}/executions`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        agentUserId: designerAgent.id,
        command: 'node',
        args: ['-e', 'console.log("blocked")'],
      },
    });
    expect(blockedPermission.statusCode).toBe(403);

    const secretFile = await server.inject({
      method: 'POST',
      url: `/api/workspaces/${workspace.id}/files`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        agentUserId: devAgent.id,
        path: '.env',
        content: 'SECRET=1',
      },
    });
    expect(secretFile.statusCode).toBe(403);
    expect(JSON.parse(secretFile.payload).code).toBe('SENSITIVE_PATH_BLOCKED');

    const crossRun = await server.inject({
      method: 'GET',
      url: `/api/workspaces/${workspace.id}/files?path=../other-run/file.txt&agentUserId=${devAgent.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(crossRun.statusCode).toBe(403);
    expect(JSON.parse(crossRun.payload).code).toBe('PATH_OUTSIDE_WORKSPACE');

    const auditRows = await prisma.$queryRaw<Array<{ action: string; success: boolean | number; metadata: string | null }>>`
      SELECT action, success, metadata
      FROM audit_logs
      WHERE targetId = ${workspace.id}
         OR metadata LIKE ${`%${workspace.id}%`}
      ORDER BY createdAt DESC
      LIMIT 20
    `;
    expect(auditRows.some((row) => row.action === 'workspace.create' && Number(row.success) === 1)).toBe(true);
    expect(auditRows.some((row) => row.action === 'workspace.execution.blocked' && Number(row.success) === 0)).toBe(true);
    expect(auditRows.some((row) => row.action === 'workspace.file.write' && Number(row.success) === 0 && row.metadata?.includes('.env'))).toBe(true);
  });
});
