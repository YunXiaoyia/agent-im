import { beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { prisma } from '../src/prisma';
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
  return JSON.parse(res.payload).token;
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

describe('Mention Parsing', () => {
  it('should parse explicit mentions from REST message', async () => {
    const aliceToken = await registerAndLogin(`alice_mention_${Date.now()}`);
    const bobToken = await registerAndLogin(`bob_mention_${Date.now()}`);

    const bobMe = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${bobToken}` },
    });
    const bobId = JSON.parse(bobMe.payload).user.id;

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'DIRECT', memberIds: [bobId] },
    });
    const threadId = JSON.parse(createRes.payload).thread.id;

    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { content: 'Hi @bob', mentions: [bobId] },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.message.mentions).toContain(bobId);
  });
});

describe('Agent Mention Dispatch via WebSocket', () => {
  let aliceToken: string;
  let threadId: string;
  const socketServer = createMemorySocketServer();

  beforeAll(async () => {
    const ts = Date.now();
    aliceToken = await registerAndLogin(`alice_ws_agent_${ts}`);

    const agents = await prisma.user.findMany({ where: { type: 'AGENT' } });
    const agentId = agents[0]?.id;
    if (!agentId) throw new Error('No seeded agents found');

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'Agent Test', memberIds: [agentId] },
    });
    threadId = JSON.parse(createRes.payload).thread.id;
  });

  it('should receive agent:typing and message:stream when mentioning agent', async () => {
    const aliceSocket = new MemorySocket(socketServer, aliceToken);
    await aliceSocket.start();
    await aliceSocket.emitClientEvent('thread:join', { threadId });

    const events: any[] = [];
    aliceSocket.onServerEvent('invocation:update', (data) => events.push({ type: 'invocation:update', data }));
    aliceSocket.onServerEvent('agent:typing', (data) => events.push({ type: 'agent:typing', data }));
    aliceSocket.onServerEvent('message:stream', (data) => events.push({ type: 'message:stream', data }));
    aliceSocket.onServerEvent('message:new', (data) => events.push({ type: 'message:new', data }));

    const agents = await prisma.user.findMany({ where: { type: 'AGENT' } });
    const agent = agents[0];
    await aliceSocket.emitClientEvent('message:send', {
      threadId,
      content: `Hello @${agent.username}`,
    });

    await waitForCondition(() => {
      const invocationEvents = events.filter((event) => event.type === 'invocation:update');
      return invocationEvents.some((event) => event.data.invocation.state === 'COMPLETED');
    }, 5000);

    const typingEvents = events.filter((event) => event.type === 'agent:typing');
    const streamEvents = events.filter((event) => event.type === 'message:stream');
    const invocationEvents = events.filter((event) => event.type === 'invocation:update');
    const newMsgEvents = events.filter((event) => event.type === 'message:new' && event.data.senderId === agent.id);

    expect(typingEvents.length).toBeGreaterThan(0);
    expect(streamEvents.length).toBeGreaterThan(0);
    expect(invocationEvents.length).toBeGreaterThan(0);
    expect(newMsgEvents.length).toBeGreaterThan(0);

    expect(invocationEvents[0].data.invocation.threadId).toBe(threadId);
    expect(invocationEvents[0].data.invocation.agentUserId).toBe(agent.id);
    expect(invocationEvents.map((event) => event.data.invocation.state)).toContain('PENDING');
    expect(invocationEvents.map((event) => event.data.invocation.state)).toContain('RUNNING');
    expect(invocationEvents.map((event) => event.data.invocation.state)).toContain('COMPLETED');
    expect(typingEvents.some((event) => event.data.threadId === threadId && event.data.agentId === agent.id && event.data.active === true)).toBe(true);
    expect(typingEvents.some((event) => event.data.threadId === threadId && event.data.agentId === agent.id && event.data.active === false)).toBe(true);
    expect(streamEvents.every((event) => event.data.threadId === threadId && event.data.agentId === agent.id)).toBe(true);
    expect(streamEvents.every((event) => typeof event.data.invocationId === 'string' && typeof event.data.messageId === 'string')).toBe(true);

    await aliceSocket.disconnect();
  }, 30000);

  it('should persist agent message to database', async () => {
    const aliceSocket = new MemorySocket(socketServer, aliceToken);
    await aliceSocket.start();
    await aliceSocket.emitClientEvent('thread:join', { threadId });

    const beforeCount = await prisma.message.count({ where: { threadId } });
    const agents = await prisma.user.findMany({ where: { type: 'AGENT' } });
    const agent = agents[0];

    await aliceSocket.emitClientEvent('message:send', {
      threadId,
      content: `Help me @${agent.username}`,
    });

    await waitForMs(2000);

    const afterCount = await prisma.message.count({ where: { threadId } });
    expect(afterCount).toBeGreaterThan(beforeCount);

    const agentMessages = await prisma.message.findMany({
      where: { threadId, senderId: agent.id },
      orderBy: { createdAt: 'desc' },
      take: 1,
    });
    expect(agentMessages.length).toBeGreaterThan(0);
    expect(agentMessages[0].content.length).toBeGreaterThan(0);

    await aliceSocket.disconnect();
  });

  it('should handle non-agent mention without crash', async () => {
    const aliceSocket = new MemorySocket(socketServer, aliceToken);
    await aliceSocket.start();

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'Empty', memberIds: [] },
    });
    const emptyThreadId = JSON.parse(createRes.payload).thread.id;

    await aliceSocket.emitClientEvent('thread:join', { threadId: emptyThreadId });
    await aliceSocket.emitClientEvent('message:send', {
      threadId: emptyThreadId,
      content: 'Hi @alice',
    });

    await waitForMs(300);
    await aliceSocket.disconnect();
    expect(true).toBe(true);
  });
});

describe('Agent Mention Dispatch via REST', () => {
  it('should trigger agent response when sending message with mentions via REST', async () => {
    const aliceToken = await registerAndLogin(`alice_rest_agent_${Date.now()}`);
    const agents = await prisma.user.findMany({ where: { type: 'AGENT' } });
    const agentId = agents[0]?.id;
    if (!agentId) throw new Error('No seeded agents found');

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'REST Agent Test', memberIds: [agentId] },
    });
    const threadId = JSON.parse(createRes.payload).thread.id;

    const beforeCount = await prisma.message.count({ where: { threadId } });
    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { content: 'Hello there', mentions: [agentId] },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(typeof body.requestKey).toBe('string');
    expect(body.invocationIds).toHaveLength(1);

    await waitForMs(2000);
    const afterCount = await prisma.message.count({ where: { threadId } });
    expect(afterCount).toBeGreaterThan(beforeCount);
  });

  it('should route task messages without explicit mentions to the PM member by default', async () => {
    const aliceToken = await registerAndLogin(`alice_default_pm_${Date.now()}`);
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: { agentConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    const pmAgent = agents.find((agent) => agent.agentConfig?.role === 'PM');
    const devAgent = agents.find((agent) => agent.agentConfig?.role === 'DEV');
    if (!pmAgent || !devAgent) throw new Error('PM or DEV agent not found');

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'Default PM Test', memberIds: [pmAgent.id, devAgent.id] },
    });
    const threadId = JSON.parse(createRes.payload).thread.id;

    const sendRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        content: '请实现一个带登录状态的网页版工作台',
        clientRequestId: `default-pm-${Date.now()}`,
      },
    });
    expect(sendRes.statusCode).toBe(201);
    const body = JSON.parse(sendRes.payload);
    expect(body.message.mentions).toEqual([]);
    expect(body.invocationIds).toHaveLength(1);

    await waitForCondition(async () => {
      const rows = await prisma.$queryRaw<Array<{ agentUserId: string; state: string }>>`
        SELECT agentUserId, state
        FROM agent_invocations
        WHERE id = ${body.invocationIds[0]}
      `;
      return rows[0]?.state === 'COMPLETED';
    }, 5000);

    const invocationRows = await prisma.$queryRaw<Array<{ agentUserId: string }>>`
      SELECT agentUserId
      FROM agent_invocations
      WHERE id = ${body.invocationIds[0]}
    `;
    expect(invocationRows[0].agentUserId).toBe(pmAgent.id);

    const sourceMessageInvocations = await prisma.$queryRaw<Array<{ agentUserId: string }>>`
      SELECT agentUserId
      FROM agent_invocations
      WHERE sourceMessageId = ${body.message.id}
    `;
    expect(sourceMessageInvocations.map((row) => row.agentUserId)).toEqual([pmAgent.id]);
  });

  it('should keep explicit point-to-point agent mentions out of the default PM route', async () => {
    const aliceToken = await registerAndLogin(`alice_point_agent_${Date.now()}`);
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: { agentConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    const pmAgent = agents.find((agent) => agent.agentConfig?.role === 'PM');
    const devAgent = agents.find((agent) => agent.agentConfig?.role === 'DEV');
    if (!pmAgent || !devAgent) throw new Error('PM or DEV agent not found');

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'Point Agent Test', memberIds: [pmAgent.id, devAgent.id] },
    });
    const threadId = JSON.parse(createRes.payload).thread.id;

    const sendRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: {
        content: `@${devAgent.username} 请只给实现建议`,
        mentions: [devAgent.id],
        clientRequestId: `point-agent-${Date.now()}`,
      },
    });
    expect(sendRes.statusCode).toBe(201);
    const body = JSON.parse(sendRes.payload);
    expect(body.message.mentions).toEqual([devAgent.id]);
    expect(body.invocationIds).toHaveLength(1);

    const invocationRows = await prisma.$queryRaw<Array<{ agentUserId: string }>>`
      SELECT agentUserId
      FROM agent_invocations
      WHERE id = ${body.invocationIds[0]}
    `;
    expect(invocationRows[0].agentUserId).toBe(devAgent.id);
  });
});
