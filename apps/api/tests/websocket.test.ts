import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/index';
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

describe('WebSocket', () => {
  let aliceToken: string;
  let bobToken: string;
  let aliceId: string;
  let bobId: string;
  let threadId: string;
  const socketServer = createMemorySocketServer();
  const sockets: MemorySocket[] = [];

  async function createSocket(token: string): Promise<MemorySocket> {
    const socket = new MemorySocket(socketServer, token);
    sockets.push(socket);
    await socket.start();
    return socket;
  }

  beforeAll(async () => {
    const ts = Date.now();
    aliceToken = await registerAndLogin(`alice_ws_${ts}`);
    bobToken = await registerAndLogin(`bob_ws_${ts}`);

    const aliceMe = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    aliceId = JSON.parse(aliceMe.payload).user.id;

    const bobMe = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${bobToken}` },
    });
    bobId = JSON.parse(bobMe.payload).user.id;

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'DIRECT', memberIds: [bobId] },
    });
    threadId = JSON.parse(createRes.payload).thread.id;
  });

  afterAll(async () => {
    for (const socket of sockets) {
      await socket.disconnect();
    }
  });

  afterEach(async () => {
    while (sockets.length > 0) {
      const socket = sockets.pop();
      if (socket) {
        await socket.disconnect();
      }
    }
  });

  it('should connect with valid token', async () => {
    const aliceSocket = await createSocket(aliceToken);
    const bobSocket = await createSocket(bobToken);

    const aliceStatus = await aliceSocket.onceServerEvent<any>('user:status');
    const bobStatus = await bobSocket.onceServerEvent<any>('user:status');
    const alicePresence = await aliceSocket.onceServerEvent<any>('presence:sync');
    const bobPresence = await bobSocket.onceServerEvent<any>('presence:sync');
    expect(aliceStatus.status).toBe('ONLINE');
    expect(bobStatus.status).toBe('ONLINE');
    expect(alicePresence.onlineUserIds).toContain(aliceId);
    expect(bobPresence.onlineUserIds).toContain(bobId);
  });

  it('should update user status to ONLINE on connect and broadcast', async () => {
    const observerSocket = await createSocket(bobToken);
    observerSocket.removeAllServerListeners('user:status');

    const tmpSocket = await createSocket(aliceToken);
    const status = await observerSocket.onceServerEvent<any>('user:status');
    expect(status.userId).toBe(aliceId);
    expect(status.status).toBe('ONLINE');

    await tmpSocket.disconnect();
  });

  it('should update user status to OFFLINE on disconnect and broadcast', async () => {
    const observerSocket = await createSocket(bobToken);
    observerSocket.removeAllServerListeners('user:status');

    const tmpSocket = await createSocket(aliceToken);
    await observerSocket.onceServerEvent('user:status');
    const offlinePromise = observerSocket.onceServerEvent<any>('user:status');
    await tmpSocket.disconnect();
    const offlineStatus = await offlinePromise;
    expect(offlineStatus.userId).toBe(aliceId);
    expect(offlineStatus.status).toBe('OFFLINE');
  });

  it('should only broadcast OFFLINE after the last connection disconnects', async () => {
    const observerSocket = await createSocket(bobToken);
    observerSocket.removeAllServerListeners('user:status');
    const statusEvents: any[] = [];
    observerSocket.onServerEvent('user:status', (payload) => {
      statusEvents.push(payload);
    });

    const firstSocket = await createSocket(aliceToken);
    await waitForMs(20);
    const onlineStatus = statusEvents.shift();
    expect(onlineStatus.userId).toBe(aliceId);
    expect(onlineStatus.status).toBe('ONLINE');

    const secondSocket = await createSocket(aliceToken);
    await waitForMs(150);
    expect(statusEvents).toHaveLength(0);

    await firstSocket.disconnect();
    await waitForMs(150);
    expect(statusEvents).toHaveLength(0);

    await secondSocket.disconnect();
    await waitForMs(20);
    const finalOffline = statusEvents.shift();
    expect(finalOffline.userId).toBe(aliceId);
    expect(finalOffline.status).toBe('OFFLINE');
  });

  it('should sync current presence snapshot for reconnecting clients', async () => {
    const aliceSocket = await createSocket(aliceToken);
    await aliceSocket.onceServerEvent('presence:sync');

    const bobSocket = await createSocket(bobToken);
    const bobPresence = await bobSocket.onceServerEvent<any>('presence:sync');
    expect(bobPresence.onlineUserIds).toEqual(expect.arrayContaining([aliceId, bobId]));
  });

  it('should join thread and receive message:new', async () => {
    const aliceSocket = await createSocket(aliceToken);
    const bobSocket = await createSocket(bobToken);

    await aliceSocket.emitClientEvent('thread:join', { threadId });
    await bobSocket.emitClientEvent('thread:join', { threadId });

    const msgPromise = bobSocket.onceServerEvent<any>('message:new');
    await aliceSocket.emitClientEvent('message:send', { threadId, content: 'Hello via WS' });
    const msg = await msgPromise;

    expect(msg.content).toBe('Hello via WS');
    expect(msg.senderId).toBe(aliceId);
    expect(msg.threadId).toBe(threadId);
  });

  it('should reject message:send for non-member thread', async () => {
    const charlieToken = await registerAndLogin(`charlie_ws_${Date.now()}`);
    const charlieSocket = await createSocket(charlieToken);

    await charlieSocket.emitClientEvent('thread:join', { threadId });
    const errPromise = charlieSocket.onceServerEvent<any>('error');
    await charlieSocket.emitClientEvent('message:send', { threadId, content: 'Intruder' });
    const err = await errPromise;
    expect(err.code).toBe('FORBIDDEN');
  });

  it('should handle thread:join and thread:leave', async () => {
    const aliceSocket = await createSocket(aliceToken);
    const bobSocket = await createSocket(bobToken);
    const tmpSocket = await createSocket(aliceToken);

    await aliceSocket.emitClientEvent('thread:join', { threadId });
    await bobSocket.emitClientEvent('thread:join', { threadId });
    await tmpSocket.emitClientEvent('thread:join', { threadId });

    const msgPromise = tmpSocket.onceServerEvent<any>('message:new');
    await bobSocket.emitClientEvent('message:send', { threadId, content: 'After join' });
    const msg = await msgPromise;
    expect(msg.content).toBe('After join');

    await tmpSocket.emitClientEvent('thread:leave', { threadId });
    const noMsgPromise = Promise.race([
      tmpSocket.onceServerEvent('message:new').then(() => 'received'),
      waitForMs(200).then(() => 'timeout'),
    ]);
    await bobSocket.emitClientEvent('message:send', { threadId, content: 'After leave' });
    const result = await noMsgPromise;
    expect(result).toBe('timeout');
  });

  it('should broadcast typing event', async () => {
    const aliceSocket = await createSocket(aliceToken);
    const bobSocket = await createSocket(bobToken);

    await aliceSocket.emitClientEvent('thread:join', { threadId });
    await bobSocket.emitClientEvent('thread:join', { threadId });

    const typingPromise = bobSocket.onceServerEvent<any>('agent:typing');
    await aliceSocket.emitClientEvent('typing', { threadId });
    const typing = await typingPromise;
    expect(typing.agentId).toBe(aliceId);
    expect(typing.threadId).toBe(threadId);
  });
});
