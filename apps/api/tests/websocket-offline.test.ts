import { beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { createMemorySocketServer, MemorySocket } from './helpers/socketHarness';

async function registerAndLogin(username: string) {
  await app.inject({ method: 'POST', url: '/api/auth/register', payload: { username, password: 'testpass', nickname: username } });
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password: 'testpass' } });
  return JSON.parse(res.payload).token;
}

describe('WebSocket Offline', () => {
  let aliceToken: string;
  let bobToken: string;
  let aliceId: string;
  const socketServer = createMemorySocketServer();

  function waitForMs(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  beforeAll(async () => {
    const ts = Date.now();
    aliceToken = await registerAndLogin(`alice_off_${ts}`);
    bobToken = await registerAndLogin(`bob_off_${ts}`);
    const aliceMe = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    aliceId = JSON.parse(aliceMe.payload).user.id;
  });

  it('should keep a user online until the final socket disconnects', async () => {
    const observer = new MemorySocket(socketServer, bobToken);
    await observer.start();
    await observer.onceServerEvent('presence:sync');

    observer.removeAllServerListeners('user:status');
    const statusEvents: any[] = [];
    observer.onServerEvent('user:status', (payload) => {
      statusEvents.push(payload);
    });
    const firstSocket = new MemorySocket(socketServer, aliceToken);
    await firstSocket.start();
    await waitForMs(20);
    const online = statusEvents.shift();
    expect(online.userId).toBe(aliceId);
    expect(online.status).toBe('ONLINE');

    const secondSocket = new MemorySocket(socketServer, aliceToken);
    await secondSocket.start();
    await secondSocket.onceServerEvent('presence:sync');

    await firstSocket.disconnect();
    await waitForMs(150);
    expect(statusEvents).toHaveLength(0);

    await secondSocket.disconnect();
    await waitForMs(20);
    const offline = statusEvents.shift();
    expect(offline.userId).toBe(aliceId);
    expect(offline.status).toBe('OFFLINE');

    await observer.disconnect();
  });

  it('should recover accurate presence after reconnect', async () => {
    const aliceSocket = new MemorySocket(socketServer, aliceToken);
    await aliceSocket.start();
    await aliceSocket.onceServerEvent('presence:sync');

    const observer = new MemorySocket(socketServer, bobToken);
    await observer.start();
    const snapshot = await observer.onceServerEvent<any>('presence:sync');
    expect(snapshot.onlineUserIds).toContain(aliceId);

    await aliceSocket.disconnect();
    await observer.disconnect();
  });
});
