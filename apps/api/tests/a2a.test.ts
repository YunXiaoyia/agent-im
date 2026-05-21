import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { prisma } from '../src/prisma';
import { agentRegistry } from '../src/services/agent-registry';
import { MockAgentService } from '../src/services/mock-agent';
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

describe('T6: PM Role and A2A Communication', () => {
  let aliceToken: string;
  const socketServer = createMemorySocketServer();
  const sockets: MemorySocket[] = [];

  async function createSocket(token: string): Promise<MemorySocket> {
    const socket = new MemorySocket(socketServer, token);
    sockets.push(socket);
    await socket.start();
    return socket;
  }

  beforeAll(async () => {
    aliceToken = await registerAndLogin(`alice_a2a_${Date.now()}`);
  });

  afterAll(async () => {
    for (const socket of sockets) {
      await socket.disconnect();
    }

    const allAgents = await prisma.user.findMany({ where: { type: 'AGENT' }, include: { agentConfig: true } });
    const pmAgent = allAgents.find((agent) => agent.agentConfig?.role === 'PM');
    if (pmAgent) {
      const existing = agentRegistry.get(pmAgent.id);
      if (!existing) {
        agentRegistry.register(
          pmAgent.id,
          new MockAgentService({
            agentId: pmAgent.id,
            agentName: pmAgent.nickname || pmAgent.username,
            role: 'PM',
            a2aStrategy: 'serial',
          })
        );
      }
    }
  });

  it('PM MockAgent should yield a2a_handoff when depth=0 and other agents available', async () => {
    const pmAgent = new MockAgentService({
      agentId: 'pm-test-1',
      agentName: 'PM Test',
      role: 'PM',
      a2aStrategy: 'serial',
    });

    const context = {
      threadId: 't1',
      messages: [
        {
          id: '1',
          threadId: 't1',
          senderId: 'u1',
          sender: { id: 'u1', username: 'user', nickname: null, type: 'HUMAN' as any, status: 'ONLINE' as any, createdAt: new Date().toISOString() },
          type: 'TEXT' as any,
          content: 'Plan the project',
          mentions: [],
          createdAt: new Date().toISOString(),
        },
      ],
      mentionedBy: 'u1',
      availableAgents: ['pm-test-1', 'arch-1'],
      depth: 0,
    };

    const messages: any[] = [];
    for await (const msg of pmAgent.invoke(context)) {
      messages.push(msg);
    }

    const a2aMessages = messages.filter((msg) => msg.type === 'a2a_handoff');
    expect(a2aMessages.length).toBeGreaterThan(0);
    expect(a2aMessages[0].targetAgentId).toBe('arch-1');
  });

  it('PM MockAgent should NOT yield a2a_handoff when depth >= 1', async () => {
    const pmAgent = new MockAgentService({
      agentId: 'pm-test-2',
      agentName: 'PM Test',
      role: 'PM',
      a2aStrategy: 'serial',
    });

    const context = {
      threadId: 't1',
      messages: [],
      mentionedBy: 'u1',
      availableAgents: ['pm-test-2', 'dev-1'],
      depth: 1,
    };

    const messages: any[] = [];
    for await (const msg of pmAgent.invoke(context)) {
      messages.push(msg);
    }

    expect(messages.filter((msg) => msg.type === 'a2a_handoff').length).toBe(0);
  });

  it('Non-PM agent should NOT yield a2a_handoff', async () => {
    const devAgent = new MockAgentService({
      agentId: 'dev-test-1',
      agentName: 'Dev Test',
      role: 'DEV',
    });

    const context = {
      threadId: 't1',
      messages: [],
      mentionedBy: 'u1',
      availableAgents: ['dev-test-1', 'qa-1'],
      depth: 0,
    };

    const messages: any[] = [];
    for await (const msg of devAgent.invoke(context)) {
      messages.push(msg);
    }

    expect(messages.filter((msg) => msg.type === 'a2a_handoff').length).toBe(0);
  });

  it('Serial A2A: PM mention should trigger one target agent response', async () => {
    const aliceSocket = await createSocket(aliceToken);

    const allAgents = await prisma.user.findMany({ where: { type: 'AGENT' }, include: { agentConfig: true } });
    const pmAgent = allAgents.find((agent) => agent.agentConfig?.role === 'PM');
    const otherAgent = allAgents.find((agent) => agent.agentConfig?.role === 'DEV');
    if (!pmAgent || !otherAgent) throw new Error('PM or DEV agent not found in seed');

    await prisma.agentConfig.update({
      where: { userId: pmAgent.id },
      data: { parameters: JSON.stringify({ a2aStrategy: 'serial' }) },
    });

    agentRegistry.unregister(pmAgent.id);
    agentRegistry.register(
      pmAgent.id,
      new MockAgentService({
        agentId: pmAgent.id,
        agentName: pmAgent.nickname || pmAgent.username,
        role: 'PM',
        a2aStrategy: 'serial',
      })
    );

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'A2A Serial', memberIds: [pmAgent.id, otherAgent.id] },
    });
    const threadId = JSON.parse(createRes.payload).thread.id;

    await aliceSocket.emitClientEvent('thread:join', { threadId });

    const events: any[] = [];
    aliceSocket.onServerEvent('agent:a2a', (data) => events.push({ type: 'agent:a2a', data }));
    aliceSocket.onServerEvent('message:new', (data) => events.push({ type: 'message:new', data }));

    await aliceSocket.emitClientEvent('message:send', {
      threadId,
      content: `Hey @${pmAgent.username} assign a task`,
    });

    await waitForMs(8000);

    const a2aEvents = events.filter((event) => event.type === 'agent:a2a');
    const agentMessages = events.filter((event) => event.type === 'message:new' && event.data.senderId === otherAgent.id);

    expect(a2aEvents.length).toBeGreaterThan(0);
    expect(a2aEvents[0].data.toAgentId).toBe(otherAgent.id);
    expect(agentMessages.length).toBeGreaterThan(0);
  }, 30000);

  it('Parallel A2A: PM mention should trigger multiple target agents in parallel', async () => {
    const aliceSocket = await createSocket(aliceToken);

    const allAgents = await prisma.user.findMany({ where: { type: 'AGENT' }, include: { agentConfig: true } });
    const pmAgent = allAgents.find((agent) => agent.agentConfig?.role === 'PM');
    const otherAgents = allAgents.filter((agent) => agent.agentConfig && agent.agentConfig.role !== 'PM');
    if (!pmAgent || otherAgents.length < 2) throw new Error('Not enough seeded agents for parallel test');

    await prisma.agentConfig.update({
      where: { userId: pmAgent.id },
      data: { parameters: JSON.stringify({ a2aStrategy: 'parallel' }) },
    });

    agentRegistry.unregister(pmAgent.id);
    agentRegistry.register(
      pmAgent.id,
      new MockAgentService({
        agentId: pmAgent.id,
        agentName: pmAgent.nickname || pmAgent.username,
        role: 'PM',
        a2aStrategy: 'parallel',
      })
    );

    const memberIds = [pmAgent.id, ...otherAgents.map((agent) => agent.id)];
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'A2A Parallel', memberIds },
    });
    const threadId = JSON.parse(createRes.payload).thread.id;

    await aliceSocket.emitClientEvent('thread:join', { threadId });

    const events: any[] = [];
    aliceSocket.onServerEvent('agent:a2a', (data) => events.push({ type: 'agent:a2a', data }));
    aliceSocket.onServerEvent('message:new', (data) => events.push({ type: 'message:new', data }));

    const beforeCount = await prisma.message.count({ where: { threadId } });
    await aliceSocket.emitClientEvent('message:send', {
      threadId,
      content: `Hey @${pmAgent.username} start sprint`,
    });

    await waitForMs(12000);

    const a2aEvents = events.filter((event) => event.type === 'agent:a2a');
    expect(a2aEvents.length).toBeGreaterThanOrEqual(1);

    const afterCount = await prisma.message.count({ where: { threadId } });
    expect(afterCount).toBeGreaterThan(beforeCount + 1);
  }, 30000);

  it('Anti-Cascade: A2A should not trigger further A2A beyond depth 1', async () => {
    const devAgent = new MockAgentService({
      agentId: 'dev-cascade-test',
      agentName: 'Dev Cascade',
      role: 'DEV',
    });

    const context = {
      threadId: 't-cascade',
      messages: [],
      mentionedBy: 'pm-cascade-test',
      availableAgents: ['pm-cascade-test', 'dev-cascade-test'],
      depth: 1,
    };

    const devMessages: any[] = [];
    for await (const msg of devAgent.invoke(context)) {
      devMessages.push(msg);
    }

    expect(devMessages.filter((msg) => msg.type === 'a2a_handoff').length).toBe(0);
  });
});
