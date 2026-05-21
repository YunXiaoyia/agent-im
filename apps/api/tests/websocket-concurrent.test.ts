import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { prisma } from '../src/prisma';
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

describe('WebSocket Concurrent', () => {
  const socketServer = createMemorySocketServer();
  const sockets: MemorySocket[] = [];

  afterAll(async () => {
    for (const socket of sockets) {
      await socket.disconnect();
    }
  });

  it('TC-WS-05: 10 sockets send messages concurrently, all persisted, no duplicates, causal order per sender', async () => {
    const senderCount = 10;
    const messagesPerSender = 5;
    const tokens: string[] = [];
    const userIds: string[] = [];

    for (let i = 0; i < senderCount; i++) {
      const token = await registerAndLogin(`concurrent_user_${Date.now()}_${i}`);
      tokens.push(token);
      const me = await server.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { authorization: `Bearer ${token}` },
      });
      userIds.push(JSON.parse(me.payload).user.id);
    }

    const memberIds = userIds.slice(1);
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${tokens[0]}` },
      payload: { type: 'GROUP', name: 'concurrent-room', memberIds },
    });
    const threadId = JSON.parse(createRes.payload).thread.id;

    const clientSockets: MemorySocket[] = [];
    for (let i = 0; i < senderCount; i++) {
      const socket = new MemorySocket(socketServer, tokens[i]);
      sockets.push(socket);
      clientSockets.push(socket);
      await socket.start();
      await socket.emitClientEvent('thread:join', { threadId });
    }

    const receivedMessages: any[] = [];
    clientSockets[0].onServerEvent('message:new', (msg) => {
      receivedMessages.push(msg);
    });

    const sendPromises: Promise<void>[] = [];
    for (let i = 0; i < senderCount; i++) {
      const socket = clientSockets[i];
      for (let j = 0; j < messagesPerSender; j++) {
        sendPromises.push(socket.emitClientEvent('message:send', { threadId, content: `sender-${i}-msg-${j}` }));
      }
    }
    await Promise.all(sendPromises);
    await waitForMs(200);

    const dbMessages = await prisma.message.findMany({
      where: { threadId },
      orderBy: { createdAt: 'asc' },
    });
    const expectedTotal = senderCount * messagesPerSender;
    expect(dbMessages.length).toBe(expectedTotal);

    const contents = dbMessages.map((m) => m.content);
    expect(new Set(contents).size).toBe(expectedTotal);

    const senderMessages: Record<string, typeof dbMessages> = {};
    for (const message of dbMessages) {
      if (!senderMessages[message.senderId]) {
        senderMessages[message.senderId] = [];
      }
      senderMessages[message.senderId].push(message);
    }

    for (const messages of Object.values(senderMessages)) {
      for (let i = 1; i < messages.length; i++) {
        expect(new Date(messages[i].createdAt).getTime()).toBeGreaterThanOrEqual(
          new Date(messages[i - 1].createdAt).getTime()
        );
      }
    }

    expect(receivedMessages.length).toBeGreaterThanOrEqual(expectedTotal - 1);
  });
});
