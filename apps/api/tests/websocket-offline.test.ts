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
  const socketServer = createMemorySocketServer();

  beforeAll(async () => {
    const ts = Date.now();
    aliceToken = await registerAndLogin(`alice_off_${ts}`);
    bobToken = await registerAndLogin(`bob_off_${ts}`);
  });

  it('should broadcast ONLINE then OFFLINE', async () => {
    const observer = new MemorySocket(socketServer, bobToken);
    await observer.start();
    observer.removeAllServerListeners('user:status');

    const tmp = new MemorySocket(socketServer, aliceToken);
    const onlinePromise = observer.onceServerEvent<any>('user:status');
    await tmp.start();
    const online = await onlinePromise;
    expect(online.status).toBe('ONLINE');

    const offlinePromise = observer.onceServerEvent<any>('user:status');
    await tmp.disconnect();
    const offline = await offlinePromise;
    expect(offline.status).toBe('OFFLINE');

    await observer.disconnect();
  });

  it('should broadcast ONLINE then OFFLINE again', async () => {
    const observer = new MemorySocket(socketServer, bobToken);
    await observer.start();
    observer.removeAllServerListeners('user:status');

    const tmp = new MemorySocket(socketServer, aliceToken);
    const onlinePromise = observer.onceServerEvent<any>('user:status');
    await tmp.start();
    const online = await onlinePromise;
    expect(online.status).toBe('ONLINE');

    const offlinePromise = observer.onceServerEvent<any>('user:status');
    await tmp.disconnect();
    const offline = await offlinePromise;
    expect(offline.status).toBe('OFFLINE');

    await observer.disconnect();
  });
});
