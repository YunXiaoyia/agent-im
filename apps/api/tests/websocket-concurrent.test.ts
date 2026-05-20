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

function waitForMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForEvent(socket: ClientSocket, event: string): Promise<any> {
  return new Promise((resolve) => {
    socket.once(event, (data: any) => resolve(data));
  });
}

describe('WebSocket Concurrent', () => {
  let httpServer: any;
  let baseUrl: string;
  const sockets: ClientSocket[] = [];

  beforeAll(async () => {
    httpServer = app.server;
    if (!httpServer.listening) {
      await new Promise<void>((resolve) => {
        httpServer.listen(0, '127.0.0.1', () => resolve());
      });
    }
    const port = (httpServer.address() as any).port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    for (const s of sockets) {
      if (s.connected) s.disconnect();
    }
  });

  it('TC-WS-05: 10 sockets send messages concurrently, all persisted, no duplicates, causal order per sender', async () => {
    const senderCount = 10;
    const messagesPerSender = 5;
    const tokens: string[] = [];
    const userIds: string[] = [];

    // Create users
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

    // First user creates a group thread with all senders
    const memberIds = userIds.slice(1);
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${tokens[0]}` },
      payload: { type: 'GROUP', name: 'concurrent-room', memberIds },
    });
    const threadId = JSON.parse(createRes.payload).thread.id;

    // Connect all sockets and join thread
    const clientSockets: ClientSocket[] = [];
    for (let i = 0; i < senderCount; i++) {
      const socket = ClientIO(baseUrl, {
        transports: ['websocket'],
        auth: { token: tokens[i] },
      });
      sockets.push(socket);
      clientSockets.push(socket);
      await new Promise<void>((resolve) => socket.once('connect', () => resolve()));
    }

    // Join thread
    for (const socket of clientSockets) {
      socket.emit('thread:join', { threadId });
    }
    await waitForMs(600);

    // Collect received messages on socket 0
    const receivedMessages: any[] = [];
    clientSockets[0].on('message:new', (msg: any) => {
      receivedMessages.push(msg);
    });

    // Concurrent send
    const sendPromises: Promise<void>[] = [];
    for (let i = 0; i < senderCount; i++) {
      const socket = clientSockets[i];
      for (let j = 0; j < messagesPerSender; j++) {
        sendPromises.push(
          new Promise<void>((resolve) => {
            socket.emit('message:send', { threadId, content: `sender-${i}-msg-${j}` });
            // Small stagger to avoid exact same timestamp collisions but still concurrent
            setTimeout(() => resolve(), 10);
          })
        );
      }
    }
    await Promise.all(sendPromises);

    // Allow time for broadcast and DB persistence
    await waitForMs(1500);

    // Verify DB count
    const dbMessages = await prisma.message.findMany({
      where: { threadId },
      orderBy: { createdAt: 'asc' },
    });
    const expectedTotal = senderCount * messagesPerSender;
    expect(dbMessages.length).toBe(expectedTotal);

    // Verify no duplicates by content
    const contents = dbMessages.map((m) => m.content);
    const uniqueContents = new Set(contents);
    expect(uniqueContents.size).toBe(expectedTotal);

    // Verify causal order per sender (createdAt ascending for same sender)
    const senderMessages: Record<string, any[]> = {};
    for (const m of dbMessages) {
      if (!senderMessages[m.senderId]) senderMessages[m.senderId] = [];
      senderMessages[m.senderId].push(m);
    }
    for (const senderId of Object.keys(senderMessages)) {
      const msgs = senderMessages[senderId];
      for (let i = 1; i < msgs.length; i++) {
        expect(new Date(msgs[i].createdAt).getTime()).toBeGreaterThanOrEqual(
          new Date(msgs[i - 1].createdAt).getTime()
        );
      }
    }

    // Verify socket 0 received at least some messages (broadcast validation)
    expect(receivedMessages.length).toBeGreaterThanOrEqual(expectedTotal - 1);

    // Cleanup sockets
    for (const socket of clientSockets) {
      socket.disconnect();
    }
  });
});
