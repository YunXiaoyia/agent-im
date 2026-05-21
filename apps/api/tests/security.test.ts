import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
  return JSON.parse(res.payload).token as string;
}

async function loginAdmin() {
  const res = await server.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'alice', password: 'password' },
  });
  return JSON.parse(res.payload).token as string;
}

function waitForMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('TT-9 Security Hardening', () => {
  let adminToken: string;
  let normalToken: string;
  let intruderToken: string;
  let normalUserId: string;
  let intruderUserId: string;
  let threadId: string;
  let outsiderThreadId: string;
  let agentId: string;
  const sockets: MemorySocket[] = [];
  const socketServer = createMemorySocketServer();

  beforeAll(async () => {
    adminToken = await loginAdmin();
    normalToken = await registerAndLogin(`security_user_${Date.now()}`);
    intruderToken = await registerAndLogin(`security_intruder_${Date.now()}`);

    const normalMe = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${normalToken}` },
    });
    normalUserId = JSON.parse(normalMe.payload).user.id;

    const intruderMe = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${intruderToken}` },
    });
    intruderUserId = JSON.parse(intruderMe.payload).user.id;

    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      orderBy: { createdAt: 'asc' },
    });
    agentId = agents[0].id;

    const threadRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { type: 'GROUP', name: 'security-room', memberIds: [normalUserId] },
    });
    threadId = JSON.parse(threadRes.payload).thread.id;

    const outsiderThreadRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { type: 'GROUP', name: 'security-outsider-room', memberIds: [] },
    });
    outsiderThreadId = JSON.parse(outsiderThreadRes.payload).thread.id;
  });

  afterAll(() => {
    for (const socket of sockets) {
      void socket.disconnect();
    }
  });

  it('TC-SEC-01 should enforce agent management authorization', async () => {
    const unauthList = await server.inject({
      method: 'GET',
      url: '/api/agents',
    });
    expect(unauthList.statusCode).toBe(401);

    const normalCreate = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${normalToken}` },
      payload: { username: `blocked_agent_${Date.now()}`, role: 'DEV' },
    });
    expect(normalCreate.statusCode).toBe(403);

    const normalInvoke = await server.inject({
      method: 'POST',
      url: `/api/agents/${agentId}/invoke`,
      headers: { authorization: `Bearer ${normalToken}` },
      payload: { threadId, messages: [], mentionedBy: normalUserId, availableAgents: [], depth: 0 },
    });
    expect(normalInvoke.statusCode).toBe(403);
  });

  it('TC-SEC-02 should block non-member REST thread access', async () => {
    const detailRes = await server.inject({
      method: 'GET',
      url: `/api/threads/${threadId}`,
      headers: { authorization: `Bearer ${intruderToken}` },
    });
    expect(detailRes.statusCode).toBe(403);

    const historyRes = await server.inject({
      method: 'GET',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${intruderToken}` },
    });
    expect(historyRes.statusCode).toBe(403);

    const inviteRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/members`,
      headers: { authorization: `Bearer ${intruderToken}` },
      payload: { memberIds: [intruderUserId] },
    });
    expect(inviteRes.statusCode).toBe(403);
  });

  it('TC-SEC-03 should block non-member WebSocket access and broadcasts', async () => {
    const memberSocket = new MemorySocket(socketServer, normalToken);
    const intruderSocket = new MemorySocket(socketServer, intruderToken);
    sockets.push(memberSocket, intruderSocket);
    await memberSocket.start();
    await intruderSocket.start();

    await memberSocket.emitClientEvent('thread:join', { threadId });
    await waitForMs(300);

    const joinErrorPromise = intruderSocket.onceServerEvent<{ code: string }>('error');
    await intruderSocket.emitClientEvent('thread:join', { threadId });
    const joinError = await joinErrorPromise;
    expect(joinError.code).toBe('FORBIDDEN');

    const sendErrorPromise = intruderSocket.onceServerEvent<{ code: string }>('error');
    await intruderSocket.emitClientEvent('message:send', { threadId, content: 'should fail' });
    const sendError = await sendErrorPromise;
    expect(sendError.code).toBe('FORBIDDEN');

    const noBroadcast = Promise.race([
      intruderSocket.onceServerEvent('message:new').then(() => 'received'),
      waitForMs(800).then(() => 'timeout'),
    ]);
    await memberSocket.emitClientEvent('message:send', { threadId, content: 'member message' });
    const broadcastResult = await noBroadcast;
    expect(broadcastResult).toBe('timeout');
  });

  it('TC-SEC-04 should require explicit invite before agent mention dispatch', async () => {
    const beforeMember = await prisma.threadMember.findUnique({
      where: { threadId_userId: { threadId: outsiderThreadId, userId: agentId } },
    });
    expect(beforeMember).toBeNull();

    const sendRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${outsiderThreadId}/messages`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { content: 'hello agent', mentions: [agentId] },
    });
    expect(sendRes.statusCode).toBe(201);

    await waitForMs(1000);

    const afterMember = await prisma.threadMember.findUnique({
      where: { threadId_userId: { threadId: outsiderThreadId, userId: agentId } },
    });
    expect(afterMember).toBeNull();

    const systemMessage = await prisma.message.findFirst({
      where: {
        threadId: outsiderThreadId,
        type: 'SYSTEM',
        content: { contains: 'invite the agent explicitly' },
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(systemMessage).not.toBeNull();

    const inviteRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${outsiderThreadId}/members`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { memberIds: [agentId] },
    });
    expect(inviteRes.statusCode).toBe(200);

    const joinedMember = await prisma.threadMember.findUnique({
      where: { threadId_userId: { threadId: outsiderThreadId, userId: agentId } },
    });
    expect(joinedMember).not.toBeNull();
  });

  it('should persist audit logs for blocked sensitive operations', async () => {
    const logs = await prisma.$queryRaw<Array<{ action: string; success: number }>>`
      SELECT action, success
      FROM audit_logs
      WHERE threadId = ${threadId}
         OR threadId = ${outsiderThreadId}
         OR actorId = ${intruderUserId}
      ORDER BY createdAt DESC
      LIMIT 20
    `;

    expect(logs.length).toBeGreaterThan(0);
    expect(logs.some((log) => log.action === 'ws.thread.join' && Number(log.success) === 0)).toBe(true);
  });
});
