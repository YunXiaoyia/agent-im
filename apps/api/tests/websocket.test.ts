import { describe, it, expect, beforeAll, afterAll } from 'vitest';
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

describe('WebSocket', () => {
  let aliceToken: string;
  let bobToken: string;
  let aliceId: string;
  let bobId: string;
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
    // Disconnect all client sockets first
    for (const s of sockets) {
      if (s.connected) {
        s.disconnect();
      }
    }
    // Do NOT close the HTTP server or Socket.IO server here,
    // because they are shared across test files and vitest may reuse the process.
  });

  it('should connect with valid token', async () => {
    const aliceSocket = createSocket(aliceToken);
    const bobSocket = createSocket(bobToken);
    await Promise.all([
      new Promise<void>((resolve) => aliceSocket.once('connect', () => resolve())),
      new Promise<void>((resolve) => bobSocket.once('connect', () => resolve())),
    ]);
    expect(aliceSocket.connected).toBe(true);
    expect(bobSocket.connected).toBe(true);
    aliceSocket.disconnect();
    bobSocket.disconnect();
  });

  it('should reject connection without token', async () => {
    const badSocket = ClientIO(baseUrl, {
      transports: ['websocket'],
    });
    sockets.push(badSocket);
    const err = await new Promise<any>((resolve) => {
      badSocket.once('connect_error', (e) => resolve(e));
    });
    expect(err.message).toContain('Authentication error');
    badSocket.disconnect();
  });

  it('should update user status to ONLINE on connect and broadcast', async () => {
    const observerSocket = createSocket(bobToken);
    await new Promise<void>((resolve) => observerSocket.once('connect', () => resolve()));

    // Wait for any stale status events to drain
    await waitForMs(100);

    const statusPromise = waitForEvent(observerSocket, 'user:status');
    const tmpSocket = createSocket(aliceToken);
    await waitForEvent(tmpSocket, 'connect');

    const status = await statusPromise;
    expect(status.userId).toBe(aliceId);
    expect(status.status).toBe('ONLINE');
    tmpSocket.disconnect();
    observerSocket.disconnect();
  });

  it('should update user status to OFFLINE on disconnect and broadcast', async () => {
    const observerSocket = createSocket(bobToken);
    await new Promise<void>((resolve) => observerSocket.once('connect', () => resolve()));

    // Drain any stale events from previous tests
    observerSocket.removeAllListeners('user:status');

    const tmpSocket = createSocket(aliceToken);
    await waitForEvent(tmpSocket, 'connect');

    // Wait for the ONLINE status from the new connection first
    let onlineStatus = await waitForEvent(observerSocket, 'user:status');
    // The first event may be OFFLINE from a previous test disconnect; keep listening until ONLINE
    while (onlineStatus.status !== 'ONLINE' || onlineStatus.userId !== aliceId) {
      onlineStatus = await waitForEvent(observerSocket, 'user:status');
    }
    expect(onlineStatus.userId).toBe(aliceId);
    expect(onlineStatus.status).toBe('ONLINE');

    tmpSocket.disconnect();

    // Wait for the OFFLINE status after disconnect
    let offlineStatus = await waitForEvent(observerSocket, 'user:status');
    while (offlineStatus.status !== 'OFFLINE' || offlineStatus.userId !== aliceId) {
      offlineStatus = await waitForEvent(observerSocket, 'user:status');
    }
    expect(offlineStatus.userId).toBe(aliceId);
    expect(offlineStatus.status).toBe('OFFLINE');
    observerSocket.disconnect();
  });

  it('should join thread and receive message:new', async () => {
    const aliceSocket = createSocket(aliceToken);
    const bobSocket = createSocket(bobToken);
    await Promise.all([
      new Promise<void>((resolve) => aliceSocket.once('connect', () => resolve())),
      new Promise<void>((resolve) => bobSocket.once('connect', () => resolve())),
    ]);

    // Wait a bit for any connect-time events to settle
    await waitForMs(200);

    aliceSocket.emit('thread:join', { threadId });
    bobSocket.emit('thread:join', { threadId });
    await waitForMs(500);

    const msgPromise = waitForEvent(bobSocket, 'message:new');
    aliceSocket.emit('message:send', { threadId, content: 'Hello via WS' });

    const msg = await msgPromise;
    expect(msg.content).toBe('Hello via WS');
    expect(msg.senderId).toBe(aliceId);
    expect(msg.threadId).toBe(threadId);

    aliceSocket.disconnect();
    bobSocket.disconnect();
  });

  it('should reject message:send for non-member thread', async () => {
    const charlieToken = await registerAndLogin(`charlie_ws_${Date.now()}`);
    const charlieSocket = createSocket(charlieToken);
    await waitForEvent(charlieSocket, 'connect');

    // First join the thread room so we can receive the error emitted to the socket
    charlieSocket.emit('thread:join', { threadId });
    await waitForMs(300);

    const errPromise = waitForEvent(charlieSocket, 'error');
    charlieSocket.emit('message:send', { threadId, content: 'Intruder' });
    const err = await Promise.race([
      errPromise,
      waitForMs(2000).then(() => ({ code: 'TIMEOUT' })),
    ]);
    expect(err.code).toBe('FORBIDDEN');
    charlieSocket.disconnect();
  });

  it('should handle thread:join and thread:leave', async () => {
    const aliceSocket = createSocket(aliceToken);
    const bobSocket = createSocket(bobToken);
    await Promise.all([
      new Promise<void>((resolve) => aliceSocket.once('connect', () => resolve())),
      new Promise<void>((resolve) => bobSocket.once('connect', () => resolve())),
    ]);

    const tmpSocket = createSocket(aliceToken);
    await waitForEvent(tmpSocket, 'connect');

    // Ensure all sockets have joined before sending messages
    await waitForMs(200);

    tmpSocket.emit('thread:join', { threadId });
    await waitForMs(500);

    const msgPromise = waitForEvent(tmpSocket, 'message:new');
    bobSocket.emit('message:send', { threadId, content: 'After join' });
    const msg = await msgPromise;
    expect(msg.content).toBe('After join');

    tmpSocket.emit('thread:leave', { threadId });
    await waitForMs(500);

    // After leave, tmpSocket should not receive further messages in this thread
    // Use a short timeout race to confirm no message arrives
    const noMsgPromise = Promise.race([
      waitForEvent(tmpSocket, 'message:new').then(() => 'received'),
      waitForMs(800).then(() => 'timeout'),
    ]);
    bobSocket.emit('message:send', { threadId, content: 'After leave' });
    const result = await noMsgPromise;
    expect(result).toBe('timeout');

    tmpSocket.disconnect();
    aliceSocket.disconnect();
    bobSocket.disconnect();
  });

  it('should broadcast typing event', async () => {
    const aliceSocket = createSocket(aliceToken);
    const bobSocket = createSocket(bobToken);
    await Promise.all([
      new Promise<void>((resolve) => aliceSocket.once('connect', () => resolve())),
      new Promise<void>((resolve) => bobSocket.once('connect', () => resolve())),
    ]);

    // Ensure all sockets have joined before sending messages
    await waitForMs(200);

    aliceSocket.emit('thread:join', { threadId });
    bobSocket.emit('thread:join', { threadId });
    await waitForMs(500);

    const typingPromise = waitForEvent(bobSocket, 'agent:typing');
    aliceSocket.emit('typing', { threadId });
    const typing = await typingPromise;
    expect(typing.agentId).toBe(aliceId);
    expect(typing.threadId).toBe(threadId);

    aliceSocket.disconnect();
    bobSocket.disconnect();
  });
});
