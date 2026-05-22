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

type InvocationDbRow = {
  id: string;
  agentUserId: string;
  sourceMessageId: string;
  providerSessionId: string | null;
  parentInvocationId: string | null;
  rootInvocationId: string;
  depth: number;
  state: string;
  placeholderMessageId: string | null;
  errorMessageId: string | null;
  canceledById: string | null;
  threadId: string;
  handoffDigest: string | null;
  resultDigest: string | null;
};

async function getInvocationsForThread(threadId: string): Promise<InvocationDbRow[]> {
  return prisma.$queryRaw<InvocationDbRow[]>`
    SELECT id, agentUserId, sourceMessageId, providerSessionId, parentInvocationId, rootInvocationId, depth, state, placeholderMessageId, errorMessageId, canceledById, threadId, handoffDigest, resultDigest
    FROM agent_invocations
    WHERE threadId = ${threadId}
    ORDER BY createdAt ASC
  `;
}

class ControlledAgentService implements AgentService {
  public abortSeen = false;
  private status: AgentStatus = { state: 'idle' };

  constructor(
    private readonly options: {
      text?: string;
      delayMs?: number;
      handoffTargetId?: string;
      handoffMessage?: string;
      fail?: boolean;
      waitUntilAbort?: boolean;
    }
  ) {}

  async *invoke(context: ChatContext): AsyncIterable<AgentMessage> {
    this.status = { state: 'busy' };

    try {
      if (this.options.waitUntilAbort) {
        while (!context.abortSignal?.aborted) {
          await waitForMs(this.options.delayMs ?? 20);
        }
        this.abortSeen = true;
        return;
      }

      await waitForMs(this.options.delayMs ?? 10);
      if (context.abortSignal?.aborted) {
        this.abortSeen = true;
        return;
      }

      if (this.options.fail) {
        throw new Error('controlled failure');
      }

      if (this.options.text) {
        yield { type: 'text', content: this.options.text };
      }

      if (this.options.handoffTargetId && context.depth < 1) {
        yield {
          type: 'a2a_handoff',
          targetAgentId: this.options.handoffTargetId,
          message: this.options.handoffMessage || 'handoff',
        };
      }

      yield { type: 'done' };
    } finally {
      if (context.abortSignal?.aborted) {
        this.abortSeen = true;
      }
      this.status = { state: 'idle' };
    }
  }

  getStatus(): AgentStatus {
    return this.status;
  }
}

describe('T11: Agent Invocation lifecycle', () => {
  const socketServer = createMemorySocketServer();
  const sockets: MemorySocket[] = [];
  const originalServices = new Map<string, AgentService | undefined>();
  let aliceToken: string;

  async function createSocket(token: string) {
    const socket = new MemorySocket(socketServer, token);
    sockets.push(socket);
    await socket.start();
    return socket;
  }

  async function createThreadWithAgents(memberIds: string[]) {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: `invocation-${Date.now()}`, memberIds },
    });
    return JSON.parse(createRes.payload).thread.id as string;
  }

  function overrideAgent(agentUserId: string, service: AgentService) {
    if (!originalServices.has(agentUserId)) {
      originalServices.set(agentUserId, agentRegistry.get(agentUserId));
    }
    agentRegistry.register(agentUserId, service);
  }

  beforeAll(async () => {
    aliceToken = await registerAndLogin(`alice_invocation_${Date.now()}`);
  });

  afterEach(async () => {
    for (const socket of sockets.splice(0, sockets.length)) {
      await socket.disconnect();
    }
    for (const [agentUserId, service] of originalServices.entries()) {
      if (service) {
        agentRegistry.register(agentUserId, service);
      }
    }
    originalServices.clear();
    delete process.env.AGENT_INVOCATION_TIMEOUT_MS;
  });

  afterAll(async () => {
    for (const socket of sockets.splice(0, sockets.length)) {
      await socket.disconnect();
    }
  });

  it('TC-INV-01 should persist invocation state transitions and terminal success', async () => {
    const agent = await prisma.user.findFirst({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    if (!agent) throw new Error('No agent found');

    overrideAgent(agent.id, new ControlledAgentService({ text: 'controlled success', delayMs: 15 }));

    const threadId = await createThreadWithAgents([agent.id]);
    const socket = await createSocket(aliceToken);
    await socket.emitClientEvent('thread:join', { threadId });

    const invocationEvents: any[] = [];
    const typingEvents: any[] = [];
    const streamEvents: any[] = [];
    socket.onServerEvent('invocation:update', (payload) => invocationEvents.push(payload));
    socket.onServerEvent('agent:typing', (payload) => typingEvents.push(payload));
    socket.onServerEvent('message:stream', (payload) => streamEvents.push(payload));

    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { content: `hello @${agent.username}`, mentions: [agent.id], clientRequestId: `success-${Date.now()}` },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.invocationIds.length).toBe(1);

    await waitForCondition(async () => {
      const rows = await getInvocationsForThread(threadId);
      return rows.some((row) => row.id === body.invocationIds[0] && row.state === 'COMPLETED');
    }, 5000);

    const rows = await getInvocationsForThread(threadId);
    expect(rows).toHaveLength(1);
    expect(rows[0].state).toBe('COMPLETED');

    const states = invocationEvents
      .map((event) => event.invocation)
      .filter((invocation) => invocation.id === body.invocationIds[0])
      .map((invocation) => invocation.state);
    expect(states).toContain('PENDING');
    expect(states).toContain('RUNNING');
    expect(states).toContain('COMPLETED');
    expect(typingEvents.some((event) => event.active === true)).toBe(true);
    expect(typingEvents.some((event) => event.active === false)).toBe(true);
    expect(streamEvents.length).toBeGreaterThan(0);

    const agentMessages = await prisma.message.findMany({
      where: { threadId, senderId: agent.id },
      orderBy: { createdAt: 'desc' },
      take: 1,
    });
    expect(agentMessages[0].content).toContain('controlled success');
  });

  it('TC-INV-02 should deduplicate duplicate submissions with the same request key', async () => {
    const agent = await prisma.user.findFirst({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    if (!agent) throw new Error('No agent found');

    overrideAgent(agent.id, new ControlledAgentService({ text: 'idempotent', delayMs: 10 }));

    const threadId = await createThreadWithAgents([agent.id]);
    const socket = await createSocket(aliceToken);
    await socket.emitClientEvent('thread:join', { threadId });

    const clientRequestId = `dup-${Date.now()}`;
    await socket.emitClientEvent('message:send', {
      threadId,
      content: `repeat @${agent.username}`,
      mentions: [agent.id],
      clientRequestId,
    });
    await socket.emitClientEvent('message:send', {
      threadId,
      content: `repeat @${agent.username}`,
      mentions: [agent.id],
      clientRequestId,
    });

    await waitForCondition(async () => {
      const rows = await getInvocationsForThread(threadId);
      return rows.length === 1 && rows[0].state === 'COMPLETED';
    }, 5000);

    const humanRows = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*) AS count
      FROM messages
      WHERE threadId = ${threadId}
        AND senderId != ${agent.id}
        AND requestKey = ${clientRequestId}
    `;
    expect(Number(humanRows[0].count)).toBe(1);

    const invocations = await getInvocationsForThread(threadId);
    expect(invocations).toHaveLength(1);

    const agentMessages = await prisma.message.findMany({
      where: { threadId, senderId: agent.id },
    });
    expect(agentMessages).toHaveLength(1);
  });

  it('TC-INV-03 should time out, stop streaming, and clean placeholder state', async () => {
    const agent = await prisma.user.findFirst({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    if (!agent) throw new Error('No agent found');

    const slowAgent = new ControlledAgentService({ waitUntilAbort: true, delayMs: 15 });
    overrideAgent(agent.id, slowAgent);
    process.env.AGENT_INVOCATION_TIMEOUT_MS = '50';

    const threadId = await createThreadWithAgents([agent.id]);
    const socket = await createSocket(aliceToken);
    await socket.emitClientEvent('thread:join', { threadId });

    const streamEvents: any[] = [];
    const typingEvents: any[] = [];
    const invocationEvents: any[] = [];
    socket.onServerEvent('message:stream', (payload) => streamEvents.push(payload));
    socket.onServerEvent('agent:typing', (payload) => typingEvents.push(payload));
    socket.onServerEvent('invocation:update', (payload) => invocationEvents.push(payload));

    await socket.emitClientEvent('message:send', {
      threadId,
      content: `timeout @${agent.username}`,
      mentions: [agent.id],
      clientRequestId: `timeout-${Date.now()}`,
    });

    await waitForCondition(async () => {
      const rows = await getInvocationsForThread(threadId);
      return rows.length === 1 && rows[0].state === 'TIMED_OUT';
    }, 5000);

    expect(slowAgent.abortSeen).toBe(true);

    const invocation = (await getInvocationsForThread(threadId))[0];
    const placeholderExists = invocation.placeholderMessageId
      ? await prisma.message.findUnique({ where: { id: invocation.placeholderMessageId } })
      : null;
    expect(placeholderExists).toBeNull();
    expect(typingEvents.some((event) => event.active === true)).toBe(true);
    expect(typingEvents.some((event) => event.active === false)).toBe(true);

    const streamCountAfterTimeout = streamEvents.length;
    await waitForMs(150);
    expect(streamEvents.length).toBe(streamCountAfterTimeout);

    const systemMessage = await prisma.message.findFirst({
      where: { threadId, type: 'SYSTEM', content: { contains: 'timed out' } },
      orderBy: { createdAt: 'desc' },
    });
    expect(systemMessage).not.toBeNull();

    const states = invocationEvents.map((event) => event.invocation.state);
    expect(states).toContain('TIMED_OUT');
  });

  it('TC-INV-04 should cancel a running invocation and propagate abort to the runtime', async () => {
    const agent = await prisma.user.findFirst({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    if (!agent) throw new Error('No agent found');

    const waitingAgent = new ControlledAgentService({ waitUntilAbort: true, delayMs: 15 });
    overrideAgent(agent.id, waitingAgent);

    const threadId = await createThreadWithAgents([agent.id]);
    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        content: `cancel @${agent.username}`,
        mentions: [agent.id],
        clientRequestId: `cancel-${Date.now()}`,
      },
    });
    expect(res.statusCode).toBe(201);
    const { invocationIds } = JSON.parse(res.payload);
    const invocationId = invocationIds[0];

    await waitForCondition(async () => {
      const rows = await getInvocationsForThread(threadId);
      return rows.some((row) => row.id === invocationId && row.state === 'RUNNING');
    }, 5000);

    const cancelRes = await server.inject({
      method: 'POST',
      url: `/api/threads/invocations/${invocationId}/cancel`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(cancelRes.statusCode).toBe(200);

    await waitForCondition(async () => {
      const rows = await getInvocationsForThread(threadId);
      return rows.some((row) => row.id === invocationId && row.state === 'CANCELED');
    }, 5000);

    await waitForCondition(() => waitingAgent.abortSeen, 5000);

    expect(waitingAgent.abortSeen).toBe(true);
    const row = (await getInvocationsForThread(threadId)).find((item) => item.id === invocationId)!;
    expect(row.canceledById).not.toBeNull();

    const placeholderExists = row.placeholderMessageId
      ? await prisma.message.findUnique({ where: { id: row.placeholderMessageId } })
      : null;
    expect(placeholderExists).toBeNull();
  });

  it('TC-INV-04 should cancel a running invocation through websocket', async () => {
    const agent = await prisma.user.findFirst({ where: { type: 'AGENT' }, orderBy: { createdAt: 'asc' } });
    if (!agent) throw new Error('No agent found');

    const waitingAgent = new ControlledAgentService({ waitUntilAbort: true, delayMs: 15 });
    overrideAgent(agent.id, waitingAgent);

    const threadId = await createThreadWithAgents([agent.id]);
    const socket = await createSocket(aliceToken);
    await socket.emitClientEvent('thread:join', { threadId });

    const invocationEvents: any[] = [];
    const errorEvents: any[] = [];
    socket.onServerEvent('invocation:update', (payload) => invocationEvents.push(payload));
    socket.onServerEvent('error', (payload) => errorEvents.push(payload));

    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        content: `cancel-ws @${agent.username}`,
        mentions: [agent.id],
        clientRequestId: `cancel-ws-${Date.now()}`,
      },
    });
    expect(res.statusCode).toBe(201);
    const { invocationIds } = JSON.parse(res.payload);
    const invocationId = invocationIds[0];

    await waitForCondition(async () => {
      const rows = await getInvocationsForThread(threadId);
      return rows.some((row) => row.id === invocationId && row.state === 'RUNNING');
    }, 5000);

    await socket.emitClientEvent('invocation:cancel', { invocationId });

    await waitForCondition(async () => {
      const rows = await getInvocationsForThread(threadId);
      return rows.some((row) => row.id === invocationId && row.state === 'CANCELED');
    }, 5000);

    await waitForCondition(() => waitingAgent.abortSeen, 5000);

    expect(errorEvents).toHaveLength(0);
    expect(invocationEvents.some((event) => event.invocation.id === invocationId && event.invocation.state === 'CANCELED')).toBe(true);
  });

  it('TC-INV-05 should preserve parent-child relationships and isolate child failure', async () => {
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: { agentConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    const pmAgent = agents.find((agent) => agent.agentConfig?.role === 'PM');
    const devAgent = agents.find((agent) => agent.agentConfig?.role === 'DEV');
    if (!pmAgent || !devAgent) throw new Error('PM or DEV agent not found');

    overrideAgent(
      pmAgent.id,
      new ControlledAgentService({
        text: 'pm completed',
        delayMs: 10,
        handoffTargetId: devAgent.id,
        handoffMessage: 'child task',
      })
    );
    overrideAgent(
      devAgent.id,
      new ControlledAgentService({
        delayMs: 10,
        fail: true,
      })
    );

    const threadId = await createThreadWithAgents([pmAgent.id, devAgent.id]);
    const socket = await createSocket(aliceToken);
    await socket.emitClientEvent('thread:join', { threadId });
    await socket.emitClientEvent('message:send', {
      threadId,
      content: `route @${pmAgent.username}`,
      mentions: [pmAgent.id],
      clientRequestId: `a2a-${Date.now()}`,
    });

    await waitForCondition(async () => {
      const rows = await getInvocationsForThread(threadId);
      return rows.length >= 2 && rows.some((row) => row.state === 'FAILED');
    }, 5000);

    const rows = await getInvocationsForThread(threadId);
    const parent = rows.find((row) => row.agentUserId === pmAgent.id);
    const child = rows.find((row) => row.agentUserId === devAgent.id);
    expect(parent).toBeDefined();
    expect(child).toBeDefined();
    expect(parent!.state).toBe('COMPLETED');
    expect(child!.state).toBe('FAILED');
    expect(child!.parentInvocationId).toBe(parent!.id);
    expect(child!.rootInvocationId).toBe(parent!.rootInvocationId);
    expect(child!.depth).toBe(1);
  });

  it('PM should orchestrate real thread agents when provider only returns text', async () => {
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: { agentConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    const pmAgent = agents.find((agent) => agent.agentConfig?.role === 'PM');
    const devAgent = agents.find((agent) => agent.agentConfig?.role === 'DEV');
    const qaAgent = agents.find((agent) => agent.agentConfig?.role === 'QA');
    if (!pmAgent || !devAgent || !qaAgent) throw new Error('PM, DEV or QA agent not found');

    overrideAgent(
      pmAgent.id,
      new ControlledAgentService({
        text: '我整理一下需求。',
        delayMs: 10,
      })
    );
    overrideAgent(
      devAgent.id,
      new ControlledAgentService({
        text: 'DEV spec ready',
        delayMs: 10,
      })
    );
    overrideAgent(
      qaAgent.id,
      new ControlledAgentService({
        text: 'QA spec ready',
        delayMs: 10,
      })
    );

    const threadId = await createThreadWithAgents([pmAgent.id, devAgent.id, qaAgent.id]);
    const socket = await createSocket(aliceToken);
    const streamEvents: any[] = [];
    socket.onServerEvent('message:stream', (payload) => streamEvents.push(payload));
    await socket.emitClientEvent('thread:join', { threadId });
    await socket.emitClientEvent('message:send', {
      threadId,
      content: `@${pmAgent.username} 安排人员做一个番茄钟的网页版`,
      mentions: [pmAgent.id],
      clientRequestId: `pm-orchestration-${Date.now()}`,
    });

    await waitForCondition(async () => {
      const rows = await getInvocationsForThread(threadId);
      return (
        rows.some((row) => row.agentUserId === pmAgent.id && row.state === 'COMPLETED') &&
        rows.some((row) => row.agentUserId === devAgent.id && row.state === 'COMPLETED') &&
        rows.some((row) => row.agentUserId === qaAgent.id && row.state === 'COMPLETED')
      );
    }, 5000);

    const rows = await getInvocationsForThread(threadId);
    const parent = rows.find((row) => row.agentUserId === pmAgent.id);
    const childAgents = rows.filter((row) => row.parentInvocationId === parent?.id).map((row) => row.agentUserId);
    expect(childAgents).toEqual(expect.arrayContaining([devAgent.id, qaAgent.id]));

    const pmMessage = await prisma.message.findFirst({
      where: { threadId, senderId: pmAgent.id, content: { contains: 'PM 编排计划' } },
    });
    expect(pmMessage?.content).toContain(`@${devAgent.username}`);
    expect(pmMessage?.content).toContain(`@${qaAgent.username}`);
    expect(pmMessage?.content).not.toContain('我整理一下需求。');
    expect(streamEvents.some((event) => event.mode === 'replace' && event.chunk.includes('PM 编排计划'))).toBe(true);
  });
});
