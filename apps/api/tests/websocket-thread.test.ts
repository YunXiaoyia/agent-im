import { describe, it, expect, beforeAll } from 'vitest';
import { io as ClientIO } from 'socket.io-client';
import { app } from '../src/index';

async function registerAndLogin(username: string) {
  await app.inject({ method: 'POST', url: '/api/auth/register', payload: { username, password: 'testpass', nickname: username } });
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password: 'testpass' } });
  return JSON.parse(res.payload).token;
}

function waitForMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('WebSocket Thread', () => {
  let aliceToken: string;
  let bobToken: string;
  let aliceId: string;
  let threadId: string;
  let httpServer: any;
  let baseUrl: string;

  beforeAll(async () => {
    httpServer = app.server;
    if (!httpServer.listening) {
      await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
    }
    const port = (httpServer.address() as any).port;
    baseUrl = `http://127.0.0.1:${port}`;
    const ts = Date.now();
    aliceToken = await registerAndLogin(`alice_thr_${ts}`);
    bobToken = await registerAndLogin(`bob_thr_${ts}`);

    const aliceMe = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${aliceToken}` } });
    aliceId = JSON.parse(aliceMe.payload).user.id;

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'DIRECT', memberIds: [JSON.parse((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${bobToken}` } })).payload).user.id] },
    });
    threadId = JSON.parse(createRes.payload).thread.id;
  });

  it('should join thread and receive message:new', async () => {
    const aliceSocket = ClientIO(baseUrl, { transports: ['websocket'], auth: { token: aliceToken } });
    const bobSocket = ClientIO(baseUrl, { transports: ['websocket'], auth: { token: bobToken } });
    await Promise.all([
      new Promise<void>((resolve) => aliceSocket.once('connect', () => resolve())),
      new Promise<void>((resolve) => bobSocket.once('connect', () => resolve())),
    ]);

    // Ensure all sockets have joined before sending messages
    await waitForMs(200);

    aliceSocket.emit('thread:join', { threadId });
    bobSocket.emit('thread:join', { threadId });
    await waitForMs(500);

    const msgPromise = new Promise<any>((resolve) => bobSocket.once('message:new', resolve));
    aliceSocket.emit('message:send', { threadId, content: 'Hello via WS' });

    const msg = await msgPromise;
    expect(msg.content).toBe('Hello via WS');
    expect(msg.senderId).toBe(aliceId);
    expect(msg.threadId).toBe(threadId);

    aliceSocket.disconnect();
    bobSocket.disconnect();
  });

  it('should handle thread:join and thread:leave', async () => {
    const aliceSocket = ClientIO(baseUrl, { transports: ['websocket'], auth: { token: aliceToken } });
    const bobSocket = ClientIO(baseUrl, { transports: ['websocket'], auth: { token: bobToken } });
    await Promise.all([
      new Promise<void>((resolve) => aliceSocket.once('connect', () => resolve())),
      new Promise<void>((resolve) => bobSocket.once('connect', () => resolve())),
    ]);

    const tmpSocket = ClientIO(baseUrl, { transports: ['websocket'], auth: { token: aliceToken } });
    await new Promise<void>((resolve) => tmpSocket.once('connect', () => resolve()));

    // Ensure all sockets have joined before sending messages
    await waitForMs(200);

    tmpSocket.emit('thread:join', { threadId });
    await waitForMs(500);

    const msgPromise = new Promise<any>((resolve) => tmpSocket.once('message:new', resolve));
    bobSocket.emit('message:send', { threadId, content: 'After join' });
    const msg = await msgPromise;
    expect(msg.content).toBe('After join');

    tmpSocket.emit('thread:leave', { threadId });
    await waitForMs(500);

    const noMsgPromise = Promise.race([
      new Promise<any>((resolve) => tmpSocket.once('message:new', () => resolve('received'))),
      waitForMs(800).then(() => 'timeout'),
    ]);
    bobSocket.emit('message:send', { threadId, content: 'After leave' });
    const result = await noMsgPromise;
    expect(result).toBe('timeout');

    tmpSocket.disconnect();
    aliceSocket.disconnect();
    bobSocket.disconnect();
  });
});
