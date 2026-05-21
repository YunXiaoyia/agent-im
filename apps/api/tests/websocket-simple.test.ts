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
  let userId: string;
  const socketServer = createMemorySocketServer();

  beforeAll(async () => {
    token = await registerAndLogin(`simple_user_${Date.now()}`);
    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    userId = JSON.parse(me.payload).user.id;
  });

  it('should connect and disconnect 3 times', async () => {
    for (let i = 0; i < 3; i++) {
      const socket = new MemorySocket(socketServer, token);
      await socket.start();
      const status = await socket.onceServerEvent<any>('user:status');
      const presence = await socket.onceServerEvent<any>('presence:sync');
      expect(status.status).toBe('ONLINE');
      expect(presence.onlineUserIds).toContain(userId);
      await socket.disconnect();
    }
  });

  it('should provide a full presence snapshot on new connection', async () => {
    const socket1 = new MemorySocket(socketServer, token);
    await socket1.start();
    await socket1.onceServerEvent('presence:sync');

    const socket2 = new MemorySocket(socketServer, token);
    await socket2.start();
    const snapshot = await socket2.onceServerEvent<any>('presence:sync');
    expect(snapshot.onlineUserIds).toContain(userId);

    await socket1.disconnect();
    await socket2.disconnect();
  });
});
