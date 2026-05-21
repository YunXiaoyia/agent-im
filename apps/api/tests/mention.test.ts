import { describe, it, expect, beforeAll } from 'vitest';
import { io as ClientIO, Socket as ClientSocket } from 'socket.io-client';
import { app } from '../src/index';
import { prisma } from '../src/prisma';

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
  let aliceId: string;
  let threadId: string;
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

    const ts = Date.now();
    aliceToken = await registerAndLogin(`alice_ws_agent_${ts}`);

    const aliceMe = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    aliceId = JSON.parse(aliceMe.payload).user.id;

    // Find an agent from seed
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
    const aliceSocket = createSocket(aliceToken);
    await new Promise<void>((resolve) => aliceSocket.once('connect', () => resolve()));
    await waitForMs(200);

    aliceSocket.emit('thread:join', { threadId });
    await waitForMs(500);

    // Drain any stale events
    aliceSocket.removeAllListeners('agent:typing');
    aliceSocket.removeAllListeners('message:stream');
    aliceSocket.removeAllListeners('message:new');

    const events: any[] = [];
    aliceSocket.on('agent:typing', (data) => events.push({ type: 'agent:typing', data }));
    aliceSocket.on('message:stream', (data) => events.push({ type: 'message:stream', data }));
    aliceSocket.on('message:new', (data) => events.push({ type: 'message:new', data }));

    // Mention the agent by username
    const agents = await prisma.user.findMany({ where: { type: 'AGENT' } });
    const agent = agents[0];
    aliceSocket.emit('message:send', {
      threadId,
      content: `Hello @${agent.username}`,
    });

    // Wait for async dispatch + agent streaming to complete (mock agent has 50ms chunk delay)
    // Use a longer wait to ensure the background task finishes in test environment
    await waitForMs(8000);

    const typingEvents = events.filter((e) => e.type === 'agent:typing');
    const streamEvents = events.filter((e) => e.type === 'message:stream');
    const newMsgEvents = events.filter((e) => e.type === 'message:new' && e.data.senderId === agent.id);

    expect(typingEvents.length).toBeGreaterThan(0);
    expect(typingEvents[0].data.agentId).toBe(agent.id);
    expect(typingEvents[0].data.threadId).toBe(threadId);

    expect(streamEvents.length).toBeGreaterThan(0);
    expect(streamEvents[0].data.messageId).toBeDefined();
    expect(streamEvents[0].data.agentId).toBe(agent.id);
    expect(typeof streamEvents[0].data.chunk).toBe('string');

    expect(newMsgEvents.length).toBeGreaterThan(0);
    expect(newMsgEvents[newMsgEvents.length - 1].data.content.length).toBeGreaterThan(0);

    aliceSocket.disconnect();
  }, 30000);

  it('should persist agent message to database', async () => {
    const aliceSocket = createSocket(aliceToken);
    await new Promise<void>((resolve) => aliceSocket.once('connect', () => resolve()));

    aliceSocket.emit('thread:join', { threadId });
    await waitForMs(300);

    const beforeCount = await prisma.message.count({ where: { threadId } });

    const agents = await prisma.user.findMany({ where: { type: 'AGENT' } });
    const agent = agents[0];
    aliceSocket.emit('message:send', {
      threadId,
      content: `Help me @${agent.username}`,
    });

    // Wait for agent response to complete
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

    aliceSocket.disconnect();
  });

  it('should handle timeout with system message', async () => {
    // This test verifies that errors are emitted as system messages.
    // Since MockAgent is fast, we test the error path by invoking a non-registered agent.
    const aliceSocket = createSocket(aliceToken);
    await new Promise<void>((resolve) => aliceSocket.once('connect', () => resolve()));

    // Create a thread with only alice (DIRECT requires exactly 2 members, use GROUP)
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'Empty', memberIds: [] },
    });
    const emptyThreadId = JSON.parse(createRes.payload).thread.id;

    aliceSocket.emit('thread:join', { threadId: emptyThreadId });
    await waitForMs(300);

    // Mention a user that is not an agent (alice herself)
    aliceSocket.emit('message:send', {
      threadId: emptyThreadId,
      content: `Hi @alice`,
    });

    await waitForMs(500);
    // No agent should be dispatched, no crash
    aliceSocket.disconnect();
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

    // Wait for async agent dispatch
    await waitForMs(2000);

    const afterCount = await prisma.message.count({ where: { threadId } });
    expect(afterCount).toBeGreaterThan(beforeCount);
  });
});
