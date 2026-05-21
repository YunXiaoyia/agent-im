import { beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { createMemorySocketServer, MemorySocket } from './helpers/socketHarness';

async function registerAndLogin(username: string) {
  await app.inject({ method: 'POST', url: '/api/auth/register', payload: { username, password: 'testpass', nickname: username } });
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password: 'testpass' } });
  return JSON.parse(res.payload).token;
}

describe('WebSocket Simple', () => {
  let token: string;
  const socketServer = createMemorySocketServer();

  beforeAll(async () => {
    token = await registerAndLogin(`simple_user_${Date.now()}`);
  });

  it('should connect and disconnect 3 times', async () => {
    for (let i = 0; i < 3; i++) {
      const socket = new MemorySocket(socketServer, token);
      await socket.start();
      const status = await socket.onceServerEvent<any>('user:status');
      expect(status.status).toBe('ONLINE');
      await socket.disconnect();
    }
  });

  it('should receive user:status after connect', async () => {
    const socket1 = new MemorySocket(socketServer, token);
    await socket1.start();
    socket1.removeAllServerListeners('user:status');

    const socket2 = new MemorySocket(socketServer, token);
    const statusPromise = socket1.onceServerEvent<any>('user:status');
    await socket2.start();
    const status = await statusPromise;
    expect(status.status).toBe('ONLINE');

    await socket1.disconnect();
    await socket2.disconnect();
  });
});
