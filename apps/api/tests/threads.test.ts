import { describe, it, expect, beforeAll } from 'vitest';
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

describe('Thread API', () => {
  let aliceToken: string;
  let bobToken: string;
  let aliceId: string;
  let bobId: string;
  let directThreadId: string;

  beforeAll(async () => {
    const ts = Date.now();
    aliceToken = await registerAndLogin(`alice_thread_${ts}`);
    bobToken = await registerAndLogin(`bob_thread_${ts}`);

    const meRes = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    aliceId = JSON.parse(meRes.payload).user.id;

    const bobMeRes = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${bobToken}` },
    });
    bobId = JSON.parse(bobMeRes.payload).user.id;

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'DIRECT', memberIds: [bobId] },
    });
    directThreadId = JSON.parse(createRes.payload).thread.id;
  });

  it('POST /api/threads - should create a direct thread', async () => {
    // Use new users to avoid returning existing thread
    const charlieToken = await registerAndLogin(`charlie_thread_${Date.now()}`);
    const charlieMe = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${charlieToken}` },
    });
    const charlieId = JSON.parse(charlieMe.payload).user.id;

    const res = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'DIRECT', memberIds: [charlieId] },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.thread.type).toBe('DIRECT');
    expect(body.thread.members.length).toBe(2);
  });

  it('POST /api/threads - should return existing direct thread', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'DIRECT', memberIds: [bobId] },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.thread.type).toBe('DIRECT');
  });

  it('POST /api/threads - should create a group thread', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'Test Group', memberIds: [bobId] },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.thread.type).toBe('GROUP');
    expect(body.thread.name).toBe('Test Group');
  });

  it('POST /api/threads - should include the requested default PM in task group members', async () => {
    const pmAgent = await prisma.user.findFirst({
      where: { type: 'AGENT', agentConfig: { is: { role: 'PM' } } },
      include: { agentConfig: true },
    });
    if (!pmAgent) throw new Error('PM agent not found');

    const res = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'Task Group', memberIds: [bobId], defaultPmId: pmAgent.id },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.thread.members.map((member: any) => member.userId)).toEqual(expect.arrayContaining([bobId, pmAgent.id]));
  });

  it('POST /api/threads - should reject non-PM defaultPmId', async () => {
    const devAgent = await prisma.user.findFirst({
      where: { type: 'AGENT', agentConfig: { is: { role: 'DEV' } } },
      include: { agentConfig: true },
    });
    if (!devAgent) throw new Error('DEV agent not found');

    const res = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'Bad Task Group', memberIds: [bobId], defaultPmId: devAgent.id },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.payload).error).toContain('defaultPmId');
  });

  it('GET /api/threads - should list threads for current user', async () => {
    const res = await server.inject({
      method: 'GET',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.threads)).toBe(true);
    expect(body.threads.length).toBeGreaterThan(0);
  });

  it('GET /api/threads/:id - should return thread detail', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'Detail Test', memberIds: [bobId] },
    });
    const { thread } = JSON.parse(createRes.payload);

    const res = await server.inject({
      method: 'GET',
      url: `/api/threads/${thread.id}`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.thread.id).toBe(thread.id);
  });

  it('GET /api/threads/:id - should reject non-member', async () => {
    const charlieToken = await registerAndLogin('charlie_thread');

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'Private', memberIds: [bobId] },
    });
    const { thread } = JSON.parse(createRes.payload);

    const res = await server.inject({
      method: 'GET',
      url: `/api/threads/${thread.id}`,
      headers: { authorization: `Bearer ${charlieToken}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it('PATCH /api/threads/:id - should rename group thread', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'Old Group', memberIds: [bobId] },
    });
    const { thread } = JSON.parse(createRes.payload);

    const res = await server.inject({
      method: 'PATCH',
      url: `/api/threads/${thread.id}`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { name: 'New Group' },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.thread.name).toBe('New Group');
  });

  it('PATCH /api/threads/:id - should reject direct thread rename', async () => {
    const res = await server.inject({
      method: 'PATCH',
      url: `/api/threads/${directThreadId}`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { name: 'Direct Name' },
    });

    expect(res.statusCode).toBe(400);
  });

  it('DELETE /api/threads/:id - should remove current user from thread list', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'GROUP', name: 'Hide Me', memberIds: [bobId] },
    });
    const { thread } = JSON.parse(createRes.payload);

    const res = await server.inject({
      method: 'DELETE',
      url: `/api/threads/${thread.id}`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(res.statusCode).toBe(204);

    const aliceList = await server.inject({
      method: 'GET',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    const aliceBody = JSON.parse(aliceList.payload);
    expect(aliceBody.threads.some((item: any) => item.id === thread.id)).toBe(false);

    const bobList = await server.inject({
      method: 'GET',
      url: '/api/threads',
      headers: { authorization: `Bearer ${bobToken}` },
    });
    const bobBody = JSON.parse(bobList.payload);
    expect(bobBody.threads.some((item: any) => item.id === thread.id)).toBe(true);
  });
});

describe('Message API', () => {
  let aliceToken: string;
  let bobId: string;
  let threadId: string;

  beforeAll(async () => {
    aliceToken = await registerAndLogin('alice_msg');
    const bobToken = await registerAndLogin('bob_msg');

    const bobMeRes = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${bobToken}` },
    });
    bobId = JSON.parse(bobMeRes.payload).user.id;

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { type: 'DIRECT', memberIds: [bobId] },
    });
    threadId = JSON.parse(createRes.payload).thread.id;
  });

  it('POST /api/threads/:id/messages - should send a message', async () => {
    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { content: 'Hello world' },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.message.content).toBe('Hello world');
  });

  it('POST /api/threads/:id/messages - should send message with mentions', async () => {
    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { content: 'Hi @bob', mentions: [bobId] },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.message.mentions).toContain(bobId);
  });

  it('GET /api/threads/:id/messages - should paginate messages', async () => {
    // Send multiple messages
    for (let i = 0; i < 5; i++) {
      await server.inject({
        method: 'POST',
        url: `/api/threads/${threadId}/messages`,
        headers: { authorization: `Bearer ${aliceToken}` },
        payload: { content: `Message ${i}` },
      });
    }

    const res = await server.inject({
      method: 'GET',
      url: `/api/threads/${threadId}/messages?limit=3`,
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.messages.length).toBe(3);
    expect(body.messages.map((message: any) => message.content)).toEqual(['Message 2', 'Message 3', 'Message 4']);
    expect(body.nextCursor).toBeDefined();
  });

  it('GET /api/threads/:id/messages - should reject non-member', async () => {
    const charlieToken = await registerAndLogin('charlie_msg');
    const res = await server.inject({
      method: 'GET',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${charlieToken}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it('POST /api/threads/:id/messages - should reject mentions outside thread', async () => {
    const charlieToken = await registerAndLogin(`charlie_msg_${Date.now()}`);
    const charlieMe = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${charlieToken}` },
    });
    const charlieId = JSON.parse(charlieMe.payload).user.id;

    const res = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { content: 'Hi @charlie', mentions: [charlieId] },
    });
    expect(res.statusCode).toBe(400);
  });
});
