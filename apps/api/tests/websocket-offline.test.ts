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

describe('WebSocket Offline', () => {
  let aliceToken: string;
  let bobToken: string;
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
    aliceToken = await registerAndLogin(`alice_off_${ts}`);
    bobToken = await registerAndLogin(`bob_off_${ts}`);
  });

  it('should broadcast ONLINE then OFFLINE', async () => {
    const observer = ClientIO(baseUrl, { transports: ['websocket'], auth: { token: bobToken } });
    await new Promise<void>((resolve) => observer.once('connect', () => resolve()));

    // drain
    await waitForMs(100);

    const onlinePromise = new Promise<any>((resolve) => observer.once('user:status', resolve));
    const tmp = ClientIO(baseUrl, { transports: ['websocket'], auth: { token: aliceToken } });
    await new Promise<void>((resolve) => tmp.once('connect', () => resolve()));

    const online = await onlinePromise;
    expect(online.status).toBe('ONLINE');

    const offlinePromise = new Promise<any>((resolve) => observer.once('user:status', resolve));
    tmp.disconnect();
    const offline = await offlinePromise;
    expect(offline.status).toBe('OFFLINE');

    observer.disconnect();
  });

  it('should broadcast ONLINE then OFFLINE again', async () => {
    const observer = ClientIO(baseUrl, { transports: ['websocket'], auth: { token: bobToken } });
    await new Promise<void>((resolve) => observer.once('connect', () => resolve()));

    await waitForMs(100);

    const onlinePromise = new Promise<any>((resolve) => observer.once('user:status', resolve));
    const tmp = ClientIO(baseUrl, { transports: ['websocket'], auth: { token: aliceToken } });
    await new Promise<void>((resolve) => tmp.once('connect', () => resolve()));

    const online = await onlinePromise;
    expect(online.status).toBe('ONLINE');

    const offlinePromise = new Promise<any>((resolve) => observer.once('user:status', resolve));
    tmp.disconnect();
    const offline = await offlinePromise;
    expect(offline.status).toBe('OFFLINE');

    observer.disconnect();
  });
});
