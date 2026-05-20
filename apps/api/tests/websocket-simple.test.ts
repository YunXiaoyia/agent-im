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

describe('WebSocket Simple', () => {
  let token: string;
  let httpServer: any;
  let baseUrl: string;

  beforeAll(async () => {
    httpServer = app.server;
    if (!httpServer.listening) {
      await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
    }
    const port = (httpServer.address() as any).port;
    baseUrl = `http://127.0.0.1:${port}`;
    token = await registerAndLogin(`simple_user_${Date.now()}`);
  });

  it('should connect and disconnect 3 times', async () => {
    for (let i = 0; i < 3; i++) {
      const socket = ClientIO(baseUrl, { transports: ['websocket'], auth: { token } });
      await new Promise<void>((resolve) => socket.once('connect', () => resolve()));
      expect(socket.connected).toBe(true);
      socket.disconnect();
      await waitForMs(100);
      expect(socket.connected).toBe(false);
    }
  });

  it('should receive user:status after connect', async () => {
    const socket1 = ClientIO(baseUrl, { transports: ['websocket'], auth: { token } });
    await new Promise<void>((resolve) => socket1.once('connect', () => resolve()));

    const socket2 = ClientIO(baseUrl, { transports: ['websocket'], auth: { token } });
    const statusPromise = new Promise<any>((resolve) => socket1.once('user:status', resolve));
    await new Promise<void>((resolve) => socket2.once('connect', () => resolve()));

    const status = await statusPromise;
    expect(status.status).toBe('ONLINE');

    socket1.disconnect();
    socket2.disconnect();
  });
});
