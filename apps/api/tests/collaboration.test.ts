import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AgentMessage, AgentService, AgentStatus, ChatContext } from '@agent-im/shared';
import { app } from '../src/index';
import { prisma } from '../src/prisma';
import { agentRegistry } from '../src/services/agent-registry';
import { createMemorySocketServer, MemorySocket } from './helpers/socketHarness';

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

async function waitForCondition(predicate: () => Promise<boolean> | boolean, timeoutMs = 5000, intervalMs = 50) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await predicate()) {
      return;
    }
    await waitForMs(intervalMs);
  }
  throw new Error(`Condition not met within ${timeoutMs}ms`);
}

class ControlledAgentService implements AgentService {
  private status: AgentStatus = { state: 'idle' };
  public contexts: ChatContext[] = [];

  constructor(
    private readonly options: {
      text?: string;
      delayMs?: number;
      fail?: boolean;
      waitUntilAbort?: boolean;
    }
  ) {}

  async *invoke(context: ChatContext): AsyncIterable<AgentMessage> {
    this.status = { state: 'busy' };
    this.contexts.push(context);
    try {
      if (this.options.waitUntilAbort) {
        while (!context.abortSignal?.aborted) {
          await waitForMs(this.options.delayMs ?? 25);
        }
        return;
      }

      await waitForMs(this.options.delayMs ?? 25);
      if (this.options.fail) {
        throw new Error('controlled failure');
      }

      if (this.options.text) {
        yield { type: 'text', content: this.options.text };
      }

      yield { type: 'done' };
    } finally {
      this.status = { state: 'idle' };
    }
  }

  getStatus(): AgentStatus {
    return this.status;
  }
}

describe('TT-13 Collaboration orchestration', () => {
  const socketServer = createMemorySocketServer();
  const sockets: MemorySocket[] = [];
  let aliceToken: string;
  let aliceId: string;

  async function createSocket(token: string) {
    const socket = new MemorySocket(socketServer, token);
    sockets.push(socket);
    await socket.start();
    return socket;
  }

  async function createThreadWithMembers(memberIds: string[]) {
    const res = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: `collab-${Date.now()}`, memberIds },
    });
    expect(res.statusCode).toBe(201);
    return JSON.parse(res.payload).thread.id as string;
  }

  beforeAll(async () => {
    aliceToken = await registerAndLogin(`alice_collab_${Date.now()}`);
    const meRes = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    aliceId = JSON.parse(meRes.payload).user.id;
  });

  afterEach(async () => {
    for (const socket of sockets.splice(0, sockets.length)) {
      await socket.disconnect();
    }
    delete process.env.AGENT_INVOCATION_TIMEOUT_MS;
  });

  afterAll(async () => {
    for (const socket of sockets.splice(0, sockets.length)) {
      await socket.disconnect();
    }
  });

  it('should create collaboration, split PM tasks across four roles, fan out invocations, and emit collaboration:update', async () => {
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: { agentConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    const targets = ['ARCHITECT', 'DEV', 'QA', 'DESIGNER']
      .map((role) => agents.find((agent) => agent.agentConfig?.role === role))
      .filter(Boolean);
    expect(targets.length).toBe(4);

    for (const [index, agent] of targets.entries()) {
      agentRegistry.register(agent.id, new ControlledAgentService({ text: `result-${index + 1}`, delayMs: 30 }));
    }

    const threadId = await createThreadWithMembers(targets.map((agent) => agent.id));
    const socket = await createSocket(aliceToken);
    await socket.emitClientEvent('thread:join', { threadId });

    const collaborationEvents: any[] = [];
    socket.onServerEvent('collaboration:update', (payload) => collaborationEvents.push(payload));

    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: targets.map((agent) => agent.id),
        question: 'Plan release',
        callbackTo: aliceId,
        triggerType: 'manual',
        idempotencyKey: `collab-${Date.now()}`,
      },
    });
    expect(res.statusCode).toBe(201);
    const { collaboration } = JSON.parse(res.payload);
    expect(collaboration.workroomThreadId).toBeTruthy();
    expect(collaboration.workroomThread).toMatchObject({
      id: collaboration.workroomThreadId,
      type: 'WORKROOM',
      parentThreadId: threadId,
      collaborationId: collaboration.id,
    });
    expect(collaboration.participants).toHaveLength(4);
    expect(collaboration.dispatchStrategy).toBe('parallel');
    expect(collaboration.plan).toContain('PM 协同编排');
    expect(collaboration.plan).toContain('fan-out / fan-in');
    expect(collaboration.participants.map((participant: any) => participant.role)).toEqual(
      expect.arrayContaining(['ARCHITECT', 'DEV', 'QA', 'DESIGNER'])
    );
    expect(collaboration.participants.map((participant: any) => participant.taskPrompt).every(Boolean)).toBe(true);
    expect(collaboration.participants.find((participant: any) => participant.role === 'ARCHITECT')?.priority).toBe('HIGH');
    expect(collaboration.participants.find((participant: any) => participant.role === 'DESIGNER')?.priority).toBe('LOW');

    await waitForCondition(async () => {
      const latest = await server.inject({
        method: 'GET',
        url: `/api/collaborations/${collaboration.id}`,
        headers: { authorization: `Bearer ${aliceToken}` },
      });
      const body = JSON.parse(latest.payload);
      return body.collaboration.state === 'COMPLETED';
    }, 10000);

    expect(collaborationEvents.length).toBeGreaterThan(0);
    const finalRes = await server.inject({
      method: 'GET',
      url: `/api/collaborations/${collaboration.id}`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    const finalBody = JSON.parse(finalRes.payload);
    expect(finalBody.collaboration.state).toBe('COMPLETED');
    expect(finalBody.collaboration.workroomThreadId).toBe(collaboration.workroomThreadId);
    expect(finalBody.collaboration.participants.every((participant: any) => participant.invocation?.state === 'COMPLETED')).toBe(true);
    expect(finalBody.collaboration.participants.every((participant: any) => participant.invocation?.threadId === collaboration.workroomThreadId)).toBe(true);
    const startedTimes = finalBody.collaboration.participants.map((participant: any) => new Date(participant.startedAt).getTime());
    expect(Math.max(...startedTimes) - Math.min(...startedTimes)).toBeLessThan(200);

    const summaryMessage = await prisma.message.findFirst({
      where: { threadId, type: 'SYSTEM', content: { contains: 'Collaboration COMPLETED' } },
      orderBy: { createdAt: 'desc' },
    });
    expect(summaryMessage?.content).toContain('COMPLETED');

    const workroomMessages = await prisma.message.findMany({
      where: { threadId: collaboration.workroomThreadId },
      orderBy: { createdAt: 'asc' },
      include: { sender: true },
    });
    expect(workroomMessages.some((message) => message.content.includes('工作室启动'))).toBe(true);
    expect(workroomMessages.filter((message) => message.content.includes('任务分派')).length).toBeGreaterThanOrEqual(4);
    expect(workroomMessages.some((message) => message.content.includes('子任务状态'))).toBe(true);
    expect(workroomMessages.some((message) => message.content.includes('工作室结论已回流主线程'))).toBe(true);
    expect(workroomMessages.some((message) => message.senderId !== aliceId && message.sender.type === 'AGENT')).toBe(true);

    const mainAgentMessages = await prisma.message.findMany({
      where: {
        threadId,
        sender: { type: 'AGENT' },
      },
    });
    expect(mainAgentMessages).toHaveLength(0);

    const workroomRes = await server.inject({
      method: 'GET',
      url: `/api/collaborations/${collaboration.id}/workroom`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(workroomRes.statusCode).toBe(200);
    expect(JSON.parse(workroomRes.payload).workroomThread.id).toBe(collaboration.workroomThreadId);
  });

  it('should deduplicate collaboration requests by idempotencyKey', async () => {
    const agents = await prisma.user.findMany({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    const target = agents[0];
    agentRegistry.register(target.id, new ControlledAgentService({ text: 'idempotent', delayMs: 20 }));

    const threadId = await createThreadWithMembers([target.id]);
    const payload = {
      targets: [target.id],
      question: 'Review design',
      callbackTo: aliceId,
      triggerType: 'manual',
      idempotencyKey: 'collab-idem-key',
    };

    const first = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload,
    });
    const second = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload,
    });

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(200);

    const firstBody = JSON.parse(first.payload);
    const secondBody = JSON.parse(second.payload);
    expect(secondBody.collaboration.id).toBe(firstBody.collaboration.id);

    const runCount = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*) AS count
      FROM collaboration_runs
      WHERE threadId = ${threadId}
        AND idempotencyKey = ${payload.idempotencyKey}
    `;
    expect(Number(runCount[0].count)).toBe(1);
  });

  it('should reject more than four targets and targets outside the thread', async () => {
    const agents = await prisma.user.findMany({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    const threadId = await createThreadWithMembers([agents[0].id, agents[1].id, agents[2].id, agents[3].id]);

    const tooMany = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: agents.slice(0, 5).map((agent) => agent.id),
        question: 'Too many',
        callbackTo: aliceId,
        triggerType: 'manual',
      },
    });
    expect(tooMany.statusCode).toBe(400);

    const notMember = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [agents[4].id],
        question: 'Not member',
        callbackTo: aliceId,
        triggerType: 'manual',
      },
    });
    expect(notMember.statusCode).toBe(403);
  });

  it('should support partial success and keep completed participant results on timeout', async () => {
    const agents = await prisma.user.findMany({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    const successAgent = agents[0];
    const slowAgent = agents[1];
    agentRegistry.register(successAgent.id, new ControlledAgentService({ text: 'fast-ok', delayMs: 20 }));
    agentRegistry.register(slowAgent.id, new ControlledAgentService({ waitUntilAbort: true, delayMs: 20 }));

    const threadId = await createThreadWithMembers([successAgent.id, slowAgent.id]);
    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [successAgent.id, slowAgent.id],
        question: 'Split work',
        callbackTo: aliceId,
        triggerType: 'manual',
        timeoutMs: 80,
      },
    });

    expect(res.statusCode).toBe(201);
    const { collaboration } = JSON.parse(res.payload);

    await waitForCondition(async () => {
      const latest = await server.inject({
        method: 'GET',
        url: `/api/collaborations/${collaboration.id}`,
        headers: { authorization: `Bearer ${aliceToken}` },
      });
      const body = JSON.parse(latest.payload);
      return ['PARTIAL', 'TIMED_OUT'].includes(body.collaboration.state);
    }, 10000);

    const latest = await server.inject({
      method: 'GET',
      url: `/api/collaborations/${collaboration.id}`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    const body = JSON.parse(latest.payload);
    expect(body.collaboration.participants.some((participant: any) => participant.state === 'COMPLETED')).toBe(true);
    expect(body.collaboration.participants.some((participant: any) => participant.state !== 'COMPLETED')).toBe(true);
  });

  it('should honor task dependencies and skip blocked dependents when a prerequisite fails', async () => {
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: { agentConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    const architectAgent = agents.find((agent) => agent.agentConfig?.role === 'ARCHITECT');
    const devAgent = agents.find((agent) => agent.agentConfig?.role === 'DEV');
    const qaAgent = agents.find((agent) => agent.agentConfig?.role === 'QA');
    if (!architectAgent || !devAgent || !qaAgent) throw new Error('ARCHITECT, DEV or QA agent not found');

    agentRegistry.register(architectAgent.id, new ControlledAgentService({ text: 'architecture ok', delayMs: 20 }));
    agentRegistry.register(devAgent.id, new ControlledAgentService({ fail: true, delayMs: 20 }));
    agentRegistry.register(qaAgent.id, new ControlledAgentService({ text: 'qa should wait', delayMs: 20 }));

    const threadId = await createThreadWithMembers([architectAgent.id, devAgent.id, qaAgent.id]);
    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [architectAgent.id, devAgent.id, qaAgent.id],
        question: 'Implement dependency-sensitive plan',
        callbackTo: aliceId,
        triggerType: 'manual',
        taskMetadata: {
          [architectAgent.id]: {
            taskTitle: 'Architecture first',
            priority: 'HIGH',
          },
          [devAgent.id]: {
            taskTitle: 'Build after architecture',
            priority: 'NORMAL',
            dependsOn: [architectAgent.id],
          },
          [qaAgent.id]: {
            taskTitle: 'Validate after build',
            priority: 'LOW',
            dependsOn: [devAgent.id],
          },
        },
      },
    });

    expect(res.statusCode).toBe(201);
    const { collaboration } = JSON.parse(res.payload);
    const initialDev = collaboration.participants.find((participant: any) => participant.targetUserId === devAgent.id);
    const initialQa = collaboration.participants.find((participant: any) => participant.targetUserId === qaAgent.id);
    expect(initialDev.dependsOn).toEqual([architectAgent.id]);
    expect(initialQa.dependsOn).toEqual([devAgent.id]);
    expect(initialDev.state).toBe('PENDING');
    expect(initialQa.state).toBe('PENDING');

    await waitForCondition(async () => {
      const latest = await server.inject({
        method: 'GET',
        url: `/api/collaborations/${collaboration.id}`,
        headers: { authorization: `Bearer ${aliceToken}` },
      });
      const body = JSON.parse(latest.payload);
      return body.collaboration.state === 'PARTIAL';
    }, 10000);

    const latest = await server.inject({
      method: 'GET',
      url: `/api/collaborations/${collaboration.id}`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    const body = JSON.parse(latest.payload);
    const architect = body.collaboration.participants.find((participant: any) => participant.targetUserId === architectAgent.id);
    const dev = body.collaboration.participants.find((participant: any) => participant.targetUserId === devAgent.id);
    const qa = body.collaboration.participants.find((participant: any) => participant.targetUserId === qaAgent.id);
    expect(architect.state).toBe('COMPLETED');
    expect(dev.state).toBe('FAILED');
    expect(qa.state).toBe('SKIPPED');
    expect(qa.errorMessage).toContain(devAgent.id);
    expect(body.collaboration.errorMessage).toContain('partial or failed');
  });

  it('should build handoff digest, inject it into child agent context, and roll result digest back to the run', async () => {
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: { agentConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    const devAgent = agents.find((agent) => agent.agentConfig?.role === 'DEV');
    if (!devAgent) throw new Error('DEV agent not found');

    const devService = new ControlledAgentService({
      text: [
        '已完成结论：保留登录页 artifact 并继续实现表单状态。',
        '未决问题：需要 PM 确认登录失败文案。',
        '```artifact document title="登录交接说明"',
        '# 登录交接说明',
        '- 复用前序原型。',
        '```',
      ].join('\n'),
      delayMs: 20,
    });
    agentRegistry.register(devAgent.id, devService);

    const threadId = await createThreadWithMembers([devAgent.id]);
    const systemUser = await prisma.user.findFirst({ where: { type: 'SYSTEM' } });
    if (!systemUser) throw new Error('SYSTEM user not found');
    const previousMessage = await prisma.message.create({
      data: {
        threadId,
        senderId: devAgent.id,
        content: [
          '前序 Agent 已给出登录页原型。',
          '```artifact document title="登录页原型"',
          '# 登录页原型',
          '用户输入用户名和密码。',
          '```',
        ].join('\n'),
        type: 'TEXT',
      },
      include: { sender: true },
    });
    const { syncArtifactsForMessage } = await import('../src/services/artifacts');
    await syncArtifactsForMessage({
      threadId,
      messageId: previousMessage.id,
      createdById: devAgent.id,
      content: previousMessage.content,
    });
    await prisma.message.create({
      data: {
        threadId,
        senderId: systemUser.id,
        content: 'PM 决策：登录页优先支持桌面浏览器。',
        type: 'SYSTEM',
      },
    });

    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [devAgent.id],
        question: '继续开发登录页',
        context: '用户已经要求不要重复背景，沿用前序登录原型。',
        callbackTo: aliceId,
        triggerType: 'manual',
        taskMetadata: {
          [devAgent.id]: {
            taskTitle: '续接开发登录页',
            taskPrompt: '基于已有登录页原型继续实现表单状态并列出未决问题。',
            priority: 'HIGH',
          },
        },
      },
    });
    expect(res.statusCode).toBe(201);
    const { collaboration } = JSON.parse(res.payload);
    expect(collaboration.handoffDigest.summary).toContain('继续开发登录页');
    expect(collaboration.handoffDigest.artifactRefs.some((artifact: any) => artifact.title === '登录页原型')).toBe(true);
    expect(collaboration.participants[0].handoffDigest.taskGoal).toContain('已有登录页原型');
    expect(collaboration.participants[0].handoffDigest.roleConstraints).toEqual(expect.arrayContaining(['以 DEV 角色回答']));

    await waitForCondition(async () => {
      const latest = await server.inject({
        method: 'GET',
        url: `/api/collaborations/${collaboration.id}`,
        headers: { authorization: `Bearer ${aliceToken}` },
      });
      const body = JSON.parse(latest.payload);
      return body.collaboration.state === 'COMPLETED';
    }, 10000);

    expect(devService.contexts[0].handoffDigest?.summary).toContain('登录页原型');
    expect(devService.contexts[0].handoffDigest?.artifactRefs.some((artifact) => artifact.title === '登录页原型')).toBe(true);
    expect(devService.contexts[0].sourceMessageId).toBe(collaboration.participants[0].invocation.sourceMessageId);
    expect(devService.contexts[0].providerSessionId).toBe(collaboration.participants[0].invocation.providerSessionId);

    const latest = await server.inject({
      method: 'GET',
      url: `/api/collaborations/${collaboration.id}`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    const body = JSON.parse(latest.payload);
    const participant = body.collaboration.participants[0];
    expect(participant.resultDigest.summary).toContain('保留登录页 artifact');
    expect(participant.resultDigest.openQuestions).toContain('需要 PM 确认登录失败文案。');
    expect(participant.invocation.resultDigest.summary).toContain('保留登录页 artifact');
    expect(body.collaboration.handoffDigest.completedConclusions.join('\n')).toContain('保留登录页 artifact');
    expect(body.collaboration.handoffDigest.artifactRefs.some((artifact: any) => artifact.title === '登录交接说明')).toBe(true);

    const invocationRows = await prisma.$queryRaw<Array<{ sourceMessageId: string; providerSessionId: string | null; handoffDigest: string | null; resultDigest: string | null }>>`
      SELECT sourceMessageId, providerSessionId, handoffDigest, resultDigest
      FROM agent_invocations
      WHERE id = ${participant.invocation.id}
    `;
    expect(invocationRows[0].sourceMessageId).toBe(collaboration.participants[0].invocation.sourceMessageId);
    expect(invocationRows[0].providerSessionId).toBe(collaboration.participants[0].invocation.providerSessionId);
    expect(JSON.parse(invocationRows[0].handoffDigest || '{}').taskTitle).toBe('续接开发登录页');
    expect(JSON.parse(invocationRows[0].resultDigest || '{}').openQuestions).toContain('需要 PM 确认登录失败文案。');
  });

  it('should reject invalid task dependency graphs before dispatching', async () => {
    const agents = await prisma.user.findMany({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    const first = agents[0];
    const second = agents[1];
    const threadId = await createThreadWithMembers([first.id, second.id]);

    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [first.id, second.id],
        question: 'Invalid dependency',
        callbackTo: aliceId,
        triggerType: 'manual',
        taskMetadata: {
          [first.id]: { dependsOn: [second.id] },
          [second.id]: { dependsOn: [first.id] },
        },
      },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.payload).error).toContain('cycle');
  });

  it('should mark collaboration as conflicted when multiple agents report the same artifact or decision conflict', async () => {
    const agents = await prisma.user.findMany({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    const first = agents[0];
    const second = agents[1];
    agentRegistry.register(first.id, new ControlledAgentService({ text: 'Option A [conflict:artifact:landing-page]', delayMs: 20 }));
    agentRegistry.register(second.id, new ControlledAgentService({ text: 'Option B [conflict:artifact:landing-page]', delayMs: 20 }));

    const threadId = await createThreadWithMembers([first.id, second.id]);
    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [first.id, second.id],
        question: 'Resolve landing page direction',
        callbackTo: aliceId,
        triggerType: 'manual',
      },
    });

    expect(res.statusCode).toBe(201);
    const { collaboration } = JSON.parse(res.payload);

    await waitForCondition(async () => {
      const latest = await server.inject({
        method: 'GET',
        url: `/api/collaborations/${collaboration.id}`,
        headers: { authorization: `Bearer ${aliceToken}` },
      });
      const body = JSON.parse(latest.payload);
      return body.collaboration.state === 'CONFLICTED';
    }, 10000);

    const latest = await server.inject({
      method: 'GET',
      url: `/api/collaborations/${collaboration.id}`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    const body = JSON.parse(latest.payload);
    expect(body.collaboration.conflicts).toHaveLength(1);
    expect(body.collaboration.conflicts[0]).toMatchObject({
      type: 'ARTIFACT',
      subjectKey: 'landing-page',
      state: 'OPEN',
    });
    expect(body.collaboration.conflicts[0].participantIds).toHaveLength(2);

    const summaryMessage = await prisma.message.findFirst({
      where: { threadId, type: 'SYSTEM', content: { contains: 'Collaboration CONFLICTED' } },
      orderBy: { createdAt: 'desc' },
    });
    expect(summaryMessage?.content).toContain('ARTIFACT:landing-page');
  });

  it('should allow cancellation and preserve finished participant results', async () => {
    const agents = await prisma.user.findMany({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    const slowAgent = agents[0];
    const doneAgent = agents[1];
    agentRegistry.register(slowAgent.id, new ControlledAgentService({ waitUntilAbort: true, delayMs: 20 }));
    agentRegistry.register(doneAgent.id, new ControlledAgentService({ text: 'done', delayMs: 20 }));

    const threadId = await createThreadWithMembers([slowAgent.id, doneAgent.id]);
    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [slowAgent.id, doneAgent.id],
        question: 'Cancel me',
        callbackTo: aliceId,
        triggerType: 'manual',
      },
    });
    const { collaboration } = JSON.parse(res.payload);

    await waitForCondition(async () => {
      const latest = await server.inject({
        method: 'GET',
        url: `/api/collaborations/${collaboration.id}`,
        headers: { authorization: `Bearer ${aliceToken}` },
      });
      const body = JSON.parse(latest.payload);
      return body.collaboration.participants.some((participant: any) => participant.state === 'RUNNING');
    }, 5000);

    const cancelRes = await server.inject({
      method: 'POST',
      url: `/api/collaborations/${collaboration.id}/cancel`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(cancelRes.statusCode).toBe(200);

    await waitForCondition(async () => {
      const latest = await server.inject({
        method: 'GET',
        url: `/api/collaborations/${collaboration.id}`,
        headers: { authorization: `Bearer ${aliceToken}` },
      });
      const body = JSON.parse(latest.payload);
      return body.collaboration.state === 'CANCELED';
    }, 10000);
  });

  it('should cancel collaboration through websocket', async () => {
    const agents = await prisma.user.findMany({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    const target = agents[0];
    agentRegistry.register(target.id, new ControlledAgentService({ waitUntilAbort: true, delayMs: 20 }));
    const threadId = await createThreadWithMembers([target.id]);
    const socket = await createSocket(aliceToken);
    await socket.emitClientEvent('thread:join', { threadId });

    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [target.id],
        question: 'Cancel over ws',
        callbackTo: aliceId,
        triggerType: 'manual',
      },
    });
    expect(res.statusCode).toBe(201);
    const { collaboration } = JSON.parse(res.payload);
    await socket.emitClientEvent('collaboration:cancel', { collaborationId: collaboration.id });

    await waitForCondition(async () => {
      const latest = await server.inject({
        method: 'GET',
        url: `/api/collaborations/${collaboration.id}`,
        headers: { authorization: `Bearer ${aliceToken}` },
      });
      const body = JSON.parse(latest.payload);
      return body.collaboration.state === 'CANCELED';
    }, 10000);
  });

  it('should reject collaboration creation when callbackTo is not thread member', async () => {
    const agents = await prisma.user.findMany({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    const target = agents[0];
    agentRegistry.register(target.id, new ControlledAgentService({ text: 'ok' }));
    const outsiderToken = await registerAndLogin(`outsider_${Date.now()}`);
    const outsiderMe = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${outsiderToken}` },
    });
    const outsiderId = JSON.parse(outsiderMe.payload).user.id;

    const threadId = await createThreadWithMembers([target.id]);
    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [target.id],
        question: 'Forbidden callback',
        callbackTo: outsiderId,
        triggerType: 'manual',
      },
    });

    expect(res.statusCode).toBe(403);
  });

  it('should reject evidence-sensitive collaboration without refs or override reason', async () => {
    const agents = await prisma.user.findMany({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    const target = agents[0];
    agentRegistry.register(target.id, new ControlledAgentService({ text: 'ok' }));
    const threadId = await createThreadWithMembers([target.id]);

    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [target.id],
        question: 'High impact task',
        callbackTo: aliceId,
        triggerType: 'high_impact',
      },
    });

    expect(res.statusCode).toBe(400);

    const allowed = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [target.id],
        question: 'High impact task with evidence',
        callbackTo: aliceId,
        triggerType: 'high_impact',
        searchEvidenceRefs: ['search-result-1'],
      },
    });
    expect(allowed.statusCode).toBe(201);

    const override = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [target.id],
        question: 'High impact task with override',
        callbackTo: aliceId,
        triggerType: 'high_impact',
        overrideReason: 'manual review already completed',
      },
    });
    expect(override.statusCode).toBe(201);

    const audit = await prisma.$queryRaw<Array<{ metadata: string | null }>>`
      SELECT metadata
      FROM audit_logs
      WHERE action = ${'collaboration.create'}
      ORDER BY createdAt DESC
      LIMIT 5
    `;
    expect(audit.some((row) => row.metadata?.includes('manual review already completed'))).toBe(true);
  });

  it('should build handoff digest without prior artifacts when thread has none', async () => {
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: { agentConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    const devAgent = agents.find((agent) => agent.agentConfig?.role === 'DEV');
    if (!devAgent) throw new Error('DEV agent not found');

    const devService = new ControlledAgentService({
      text: '已完成结论：无前置产物，直接开始新任务。',
      delayMs: 20,
    });
    agentRegistry.register(devAgent.id, devService);

    const threadId = await createThreadWithMembers([devAgent.id]);
    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [devAgent.id],
        question: '从零开始设计首页',
        callbackTo: aliceId,
        triggerType: 'manual',
        taskMetadata: {
          [devAgent.id]: {
            taskTitle: '首页设计',
            taskPrompt: '没有前置产物，请直接给出首页设计思路。',
            priority: 'NORMAL',
          },
        },
      },
    });
    expect(res.statusCode).toBe(201);
    const { collaboration } = JSON.parse(res.payload);
    expect(collaboration.handoffDigest.artifactRefs).toHaveLength(0);
    expect(collaboration.participants[0].handoffDigest.openQuestions.length).toBeGreaterThanOrEqual(1);

    await waitForCondition(async () => {
      const latest = await server.inject({
        method: 'GET',
        url: `/api/collaborations/${collaboration.id}`,
        headers: { authorization: `Bearer ${aliceToken}` },
      });
      const body = JSON.parse(latest.payload);
      return body.collaboration.state === 'COMPLETED';
    }, 10000);

    const latest = await server.inject({
      method: 'GET',
      url: `/api/collaborations/${collaboration.id}`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    const body = JSON.parse(latest.payload);
    expect(body.collaboration.handoffDigest.completedConclusions.join('\n')).toContain('无前置产物');
    expect(body.collaboration.handoffDigest.artifactRefs).toHaveLength(0);
  });

  it('should propagate handoff digest through WS collaboration:start and preserve trace fields', async () => {
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: { agentConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    const qaAgent = agents.find((agent) => agent.agentConfig?.role === 'QA');
    if (!qaAgent) throw new Error('QA agent not found');

    const qaService = new ControlledAgentService({
      text: '已完成结论：QA 已收到上下文摘要并准备测试。',
      delayMs: 20,
    });
    agentRegistry.register(qaAgent.id, qaService);

    const threadId = await createThreadWithMembers([qaAgent.id]);
    const socket = await createSocket(aliceToken);
    await socket.emitClientEvent('thread:join', { threadId });

    const collaborationEvents: any[] = [];
    socket.onServerEvent('collaboration:update', (payload) => collaborationEvents.push(payload));

    await socket.emitClientEvent('collaboration:start', {
      threadId,
      targets: [qaAgent.id],
      question: '验证登录页交互',
      context: '沿用之前的登录页原型进行 QA 验证。',
      callbackTo: aliceId,
      triggerType: 'manual',
      taskMetadata: {
        [qaAgent.id]: {
          taskTitle: '登录页 QA',
          taskPrompt: '基于已有登录页原型列出测试用例。',
          priority: 'HIGH',
        },
      },
    });

    await waitForCondition(async () => {
      const latest = await server.inject({
        method: 'GET',
        url: `/api/threads/${threadId}/collaborations`,
        headers: { authorization: `Bearer ${aliceToken}` },
      });
      const body = JSON.parse(latest.payload);
      return body.collaborations.length > 0 && body.collaborations[0].state === 'COMPLETED';
    }, 10000);

    expect(qaService.contexts.length).toBeGreaterThanOrEqual(1);
    const ctx = qaService.contexts[0];
    expect(ctx.handoffDigest).toBeDefined();
    expect(ctx.handoffDigest!.taskGoal).toContain('基于已有登录页原型列出测试用例');
    expect(ctx.handoffDigest!.roleConstraints).toEqual(expect.arrayContaining(['以 QA 角色回答']));
    expect(ctx.sourceMessageId).toBeDefined();
    expect(ctx.providerSessionId).toMatch(/^ps_[a-f0-9]{24}$/);
    expect(ctx.invocationId).toBeDefined();

    expect(collaborationEvents.length).toBeGreaterThan(0);
    const finalEvent = collaborationEvents[collaborationEvents.length - 1].collaboration;
    expect(finalEvent.state).toBe('COMPLETED');
    expect(finalEvent.handoffDigest).toBeDefined();
    expect(finalEvent.handoffDigest.completedConclusions.join('\n')).toContain('QA 已收到上下文摘要');
  });

  it('should persist PM run brief, controlled loop state, final report, and workspace PM documents', async () => {
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: { agentConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    const devAgent = agents.find((agent) => agent.agentConfig?.role === 'DEV');
    const qaAgent = agents.find((agent) => agent.agentConfig?.role === 'QA');
    if (!devAgent || !qaAgent) throw new Error('DEV or QA agent not found');

    agentRegistry.register(
      devAgent.id,
      new ControlledAgentService({
        text: [
          '已完成结论：实现已完成并生成文档产物。',
          '```artifact document title="受控循环交付物"',
          '# 受控循环交付物',
          '- PM 文档已落盘。',
          '```',
        ].join('\n'),
        delayMs: 20,
      })
    );
    agentRegistry.register(
      qaAgent.id,
      new ControlledAgentService({
        text: '已完成结论：QA 验收通过，run brief、loop state 和 final report 可追踪。',
        delayMs: 20,
      })
    );

    const threadId = await createThreadWithMembers([devAgent.id, qaAgent.id]);
    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [devAgent.id, qaAgent.id],
        question: '交付一个带 PM 受控循环文档的功能',
        context: '必须写入 run workspace，并可从主线程和工作室追踪。',
        callbackTo: aliceId,
        triggerType: 'manual',
        loopPolicy: {
          maxIterations: 8,
          maxDurationMs: 300000,
          noProgressLimit: 3,
        },
        taskMetadata: {
          [devAgent.id]: {
            role: 'DEV',
            taskTitle: '实现受控循环',
            taskPrompt: '实现 PM 受控循环状态与文档产出。',
            priority: 'HIGH',
          },
          [qaAgent.id]: {
            role: 'QA',
            taskTitle: '验收受控循环',
            taskPrompt: '验证 PM 文档、循环边界、终止条件和最终报告。',
            priority: 'NORMAL',
            dependsOn: [devAgent.id],
          },
        },
      },
    });
    expect(res.statusCode).toBe(201);
    const { collaboration } = JSON.parse(res.payload);
    expect(collaboration.runBrief.requirementSummary).toContain('PM 受控循环文档');
    expect(collaboration.runBrief.termination).toMatchObject({
      maxIterations: 8,
      maxDurationMs: 300000,
      noProgressLimit: 3,
    });
    expect(collaboration.loopState.status).toBe('RUNNING');
    expect(collaboration.loopState.history[0].action).toBe('START');
    expect(collaboration.workspace.files.map((file: any) => file.path)).toEqual(
      expect.arrayContaining(['pm/run-brief.md', 'pm/plan.md', 'pm/loop-state.md'])
    );

    await waitForCondition(async () => {
      const latest = await server.inject({
        method: 'GET',
        url: `/api/collaborations/${collaboration.id}`,
        headers: { authorization: `Bearer ${aliceToken}` },
      });
      const body = JSON.parse(latest.payload);
      return body.collaboration.state === 'COMPLETED' && body.collaboration.finalReport;
    }, 10000);

    const latest = await server.inject({
      method: 'GET',
      url: `/api/collaborations/${collaboration.id}`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    const body = JSON.parse(latest.payload);
    expect(body.collaboration.loopState.status).toBe('NORMAL');
    expect(body.collaboration.loopState.history.some((item: any) => item.action === 'CHECK_STATUS')).toBe(true);
    expect(body.collaboration.loopState.history.some((item: any) => item.action === 'MERGE_RESULTS')).toBe(true);
    expect(body.collaboration.finalReport).toMatchObject({
      status: 'NORMAL',
      deploymentStatus: 'none',
    });
    expect(body.collaboration.finalReport.finalArtifactLinks.some((artifact: any) => artifact.title === '受控循环交付物')).toBe(true);
    expect(body.collaboration.finalReport.testResults.join('\n')).toContain('QA 验收通过');
    expect(body.collaboration.workspace.files.map((file: any) => file.path)).toEqual(
      expect.arrayContaining(['pm/run-brief.md', 'pm/loop-state.md', 'pm/final-report.md'])
    );

    const briefRes = await server.inject({
      method: 'GET',
      url: `/api/workspaces/${body.collaboration.workspace.id}/files?path=pm/run-brief.md&agentUserId=${devAgent.id}`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(briefRes.statusCode).toBe(200);
    expect(JSON.parse(briefRes.payload).file.content).toContain('PM Run Brief');
    expect(JSON.parse(briefRes.payload).file.content).toContain('maxIterations: 8');

    const finalReportRes = await server.inject({
      method: 'GET',
      url: `/api/workspaces/${body.collaboration.workspace.id}/files?path=pm/final-report.md&agentUserId=${qaAgent.id}`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(finalReportRes.statusCode).toBe(200);
    expect(JSON.parse(finalReportRes.payload).file.content).toContain('PM Final Report');

    const mainSummary = await prisma.message.findFirst({
      where: { threadId, type: 'SYSTEM', content: { contains: 'finalReport: pm/final-report.md' } },
      orderBy: { createdAt: 'desc' },
    });
    expect(mainSummary?.content).toContain('Collaboration COMPLETED');
  });

  it('should stop PM loop at a human confirmation gate without dispatching child invocations', async () => {
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: { agentConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    const devAgent = agents.find((agent) => agent.agentConfig?.role === 'DEV');
    if (!devAgent) throw new Error('DEV agent not found');

    const devService = new ControlledAgentService({ text: 'should not run', delayMs: 20 });
    agentRegistry.register(devAgent.id, devService);

    const threadId = await createThreadWithMembers([devAgent.id]);
    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        targets: [devAgent.id],
        question: '需要预算确认后再执行',
        callbackTo: aliceId,
        triggerType: 'manual',
        loopPolicy: {
          humanGateRequired: true,
          humanGateReason: '需要用户确认预算',
          maxIterations: 5,
        },
      },
    });
    expect(res.statusCode).toBe(201);
    const { collaboration } = JSON.parse(res.payload);
    expect(collaboration.loopState.status).toBe('NEEDS_CONFIRMATION');
    expect(collaboration.loopState.humanGateRequired).toBe(true);
    expect(collaboration.loopState.terminationReason).toContain('预算');
    expect(collaboration.participants[0].state).toBe('PENDING');
    expect(devService.contexts).toHaveLength(0);

    await waitForMs(80);
    const latest = await server.inject({
      method: 'GET',
      url: `/api/collaborations/${collaboration.id}`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    const body = JSON.parse(latest.payload);
    expect(body.collaboration.state).toBe('RUNNING');
    expect(body.collaboration.participants[0].state).toBe('PENDING');
    expect(body.collaboration.workspace.files.map((file: any) => file.path)).toEqual(
      expect.arrayContaining(['pm/run-brief.md', 'pm/loop-state.md'])
    );
  });

  it('should block collaboration start from non-member websocket client', async () => {
    const agents = await prisma.user.findMany({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    const target = agents[0];
    agentRegistry.register(target.id, new ControlledAgentService({ text: 'ok' }));
    const threadId = await createThreadWithMembers([target.id]);
    const outsiderSocket = await createSocket(await registerAndLogin(`outsider_ws_${Date.now()}`));
    const errorPromise = outsiderSocket.onceServerEvent<{ code: string }>('error');

    await outsiderSocket.emitClientEvent('collaboration:start', {
      threadId,
      targets: [target.id],
      question: 'ws blocked',
      callbackTo: aliceId,
      triggerType: 'manual',
    });

    const error = await errorPromise;
    expect(error.code).toBe('FORBIDDEN');
  });
});
