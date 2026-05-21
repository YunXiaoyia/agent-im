import { beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { createMemorySocketServer, MemorySocket } from './helpers/socketHarness';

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
  const socketServer = createMemorySocketServer();

  beforeAll(async () => {
    const ts = Date.now();
    aliceToken = await registerAndLogin(`alice_thr_${ts}`);
    bobToken = await registerAndLogin(`bob_thr_${ts}`);

    const aliceMe = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${aliceToken}` } });
    aliceId = JSON.parse(aliceMe.payload).user.id;

    const bobId = JSON.parse((await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${bobToken}` },
    })).payload).user.id;

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'DIRECT', memberIds: [bobId] },
    });
    threadId = JSON.parse(createRes.payload).thread.id;
  });

  it('should join thread and receive message:new', async () => {
    const aliceSocket = new MemorySocket(socketServer, aliceToken);
    const bobSocket = new MemorySocket(socketServer, bobToken);
    await aliceSocket.start();
    await bobSocket.start();

    await aliceSocket.emitClientEvent('thread:join', { threadId });
    await bobSocket.emitClientEvent('thread:join', { threadId });

    const msgPromise = bobSocket.onceServerEvent<any>('message:new');
    await aliceSocket.emitClientEvent('message:send', { threadId, content: 'Hello via WS' });
    const msg = await msgPromise;
    expect(msg.content).toBe('Hello via WS');
    expect(msg.senderId).toBe(aliceId);

    await aliceSocket.disconnect();
    await bobSocket.disconnect();
  });

  it('should handle thread:join and thread:leave', async () => {
    const aliceSocket = new MemorySocket(socketServer, aliceToken);
    const bobSocket = new MemorySocket(socketServer, bobToken);
    const tmpSocket = new MemorySocket(socketServer, aliceToken);
    await aliceSocket.start();
    await bobSocket.start();
    await tmpSocket.start();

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

    await tmpSocket.disconnect();
    await aliceSocket.disconnect();
    await bobSocket.disconnect();
  });
});
