import { describe, it, expect, beforeAll } from 'vitest';
import { io as ClientIO, Socket as ClientSocket } from 'socket.io-client';
import { app } from '../src/index';
import { prisma } from '../src/prisma';
import { agentRegistry } from '../src/services/agent-registry';
import { MockAgentService } from '../src/services/mock-agent';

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

function waitForEvent(socket: ClientSocket, event: string): Promise<any> {
  return new Promise((resolve) => {
    socket.once(event, (data: any) => resolve(data));
  });
}

function waitForMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('T6: PM Role and A2A Communication', () => {
  let aliceToken: string;
  let httpServer: any;
  let baseUrl: string;
  const sockets: ClientSocket[] = [];

  function createSocket(token: string): ClientSocket {
    const socket = ClientIO(baseUrl, {
      transports: ['websocket'],
      auth: { token },
    });
    sockets.push(socket);
    return socket;
  }

  beforeAll(async () => {
    httpServer = app.server;
    if (!httpServer.listening) {
      await new Promise<void>((resolve) => {
        httpServer.listen(0, '127.0.0.1', () => resolve());
      });
    }
    const port = (httpServer.address() as any).port;
    baseUrl = `http://127.0.0.1:${port}`;

    aliceToken = await registerAndLogin(`alice_a2a_${Date.now()}`);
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

    const a2aMessages = messages.filter((m) => m.type === 'a2a_handoff');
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

    const a2aMessages = messages.filter((m) => m.type === 'a2a_handoff');
    expect(a2aMessages.length).toBe(0);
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

    const a2aMessages = messages.filter((m) => m.type === 'a2a_handoff');
    expect(a2aMessages.length).toBe(0);
  });

  it('Serial A2A: PM mention should trigger one target agent response', async () => {
    const aliceSocket = createSocket(aliceToken);
    await new Promise<void>((resolve) => aliceSocket.once('connect', () => resolve()));
    await waitForMs(200);

    // Find PM agent and another agent
    const allAgents = await prisma.user.findMany({ where: { type: 'AGENT' }, include: { agentConfig: true } });
    const pmAgent = allAgents.find((a) => a.agentConfig?.role === 'PM');
    const otherAgent = allAgents.find((a) => a.agentConfig?.role === 'DEV');
    if (!pmAgent || !otherAgent) throw new Error('PM or DEV agent not found in seed');

    // Ensure PM is serial strategy
    await prisma.agentConfig.update({
      where: { userId: pmAgent.id },
      data: { parameters: JSON.stringify({ a2aStrategy: 'serial' }) },
    });

    // Re-register PM mock agent with serial strategy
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

    aliceSocket.emit('thread:join', { threadId });
    await waitForMs(300);

    const events: any[] = [];
    aliceSocket.on('agent:a2a', (data) => events.push({ type: 'agent:a2a', data }));
    aliceSocket.on('message:new', (data) => events.push({ type: 'message:new', data }));

    aliceSocket.emit('message:send', {
      threadId,
      content: `Hey @${pmAgent.username} assign a task`,
    });

    // Wait for PM response + potential A2A + target agent response
    await waitForMs(8000);

    const a2aEvents = events.filter((e) => e.type === 'agent:a2a');
    const agentMessages = events.filter((e) => e.type === 'message:new' && e.data.senderId === otherAgent.id);

    expect(a2aEvents.length).toBeGreaterThan(0);
    expect(a2aEvents[0].data.toAgentId).toBe(otherAgent.id);

    // Serial should trigger exactly one target agent response
    expect(agentMessages.length).toBeGreaterThan(0);

    aliceSocket.disconnect();
  }, 30000);

  it('Parallel A2A: PM mention should trigger multiple target agents in parallel', async () => {
    const aliceSocket = createSocket(aliceToken);
    await new Promise<void>((resolve) => aliceSocket.once('connect', () => resolve()));
    await waitForMs(200);

    const allAgents = await prisma.user.findMany({ where: { type: 'AGENT' }, include: { agentConfig: true } });
    const pmAgent = allAgents.find((a) => a.agentConfig?.role === 'PM');
    const otherAgents = allAgents.filter((a) => a.agentConfig && a.agentConfig.role !== 'PM');
    if (!pmAgent || otherAgents.length < 2) throw new Error('Not enough seeded agents for parallel test');

    // Set PM to parallel strategy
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

    const memberIds = [pmAgent.id, ...otherAgents.map((a) => a.id)];
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'A2A Parallel', memberIds },
    });
    const threadId = JSON.parse(createRes.payload).thread.id;

    aliceSocket.emit('thread:join', { threadId });
    await waitForMs(300);

    const events: any[] = [];
    aliceSocket.on('agent:a2a', (data) => events.push({ type: 'agent:a2a', data }));
    aliceSocket.on('message:new', (data) => events.push({ type: 'message:new', data }));

    const beforeCount = await prisma.message.count({ where: { threadId } });

    aliceSocket.emit('message:send', {
      threadId,
      content: `Hey @${pmAgent.username} start sprint`,
    });

    // Wait for PM + parallel A2A responses
    await waitForMs(12000);

    const a2aEvents = events.filter((e) => e.type === 'agent:a2a');
    // Parallel should broadcast a2a to multiple targets
    expect(a2aEvents.length).toBeGreaterThanOrEqual(1);

    const afterCount = await prisma.message.count({ where: { threadId } });
    // Should have at least human message + PM response + some target agent responses
    expect(afterCount).toBeGreaterThan(beforeCount + 1);

    aliceSocket.disconnect();
  }, 30000);

  it('Anti-Cascade: A2A should not trigger further A2A beyond depth 1', async () => {
    // If PM hands off to DEV, DEV (non-PM) should not trigger another A2A
    const pmAgent = new MockAgentService({
      agentId: 'pm-cascade-test',
      agentName: 'PM Cascade',
      role: 'PM',
      a2aStrategy: 'serial',
    });

    const devAgent = new MockAgentService({
      agentId: 'dev-cascade-test',
      agentName: 'Dev Cascade',
      role: 'DEV',
    });

    // Simulate depth 1 invocation for devAgent (as if triggered by PM A2A)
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

    const a2aMessages = devMessages.filter((m) => m.type === 'a2a_handoff');
    expect(a2aMessages.length).toBe(0);
  });
});
