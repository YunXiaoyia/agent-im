import { beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/index';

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
  return JSON.parse(res.payload).token as string;
}

describe('Coordinator V2 API US1 mock run flow', () => {
  let token: string;

  beforeAll(async () => {
    token = await registerAndLogin(`coord_v2_api_${Date.now()}`);
  });

  it('creates, continues, reads status, and lists redacted logs for a mock run', async () => {
    const create = await server.inject({
      method: 'POST',
      url: '/api/coordinator-v2/runs',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        question: 'Create a small SDD plan for a mock feature',
        backend: 'mock',
        providers: ['mock'],
        interactive: false,
      },
    });
    expect(create.statusCode).toBe(201);
    const created = JSON.parse(create.payload);
    expect(created.run.id).toMatch(/^run_v2_/);
    expect(created.run.stage).toBe('DRAFTING_SPEC');
    expect(created.run.state).toBe('DRAFTING_SPEC');
    expect(created.run.providerList).toEqual(['mock']);
    expect(created.run.sddDocumentRoot).toContain(created.run.id);
    expect(created.run.documents.map((doc: any) => doc.type)).toEqual(expect.arrayContaining(['SPEC', 'PLAN', 'TASKS']));
    expect(created.run.documents.every((doc: any) => doc.contentPath?.includes(created.run.id))).toBe(true);
    expect(created.run.workerTasks).toHaveLength(3);
    expect(created.run.workerTasks.every((task: any) => task.backendTaskId)).toBe(true);
    expect(created.run.backendMappings.some((mapping: any) => mapping.role === 'PARENT')).toBe(true);
    expect(created.run.messages[0]).toMatchObject({ role: 'USER', source: 'RUN_INITIAL_QUESTION' });

    const continuation = await server.inject({
      method: 'POST',
      url: `/api/coordinator-v2/runs/${created.run.id}/continue`,
      headers: { authorization: `Bearer ${token}` },
      payload: { text: 'Add one more acceptance criterion' },
    });
    expect(continuation.statusCode).toBe(200);
    const continued = JSON.parse(continuation.payload);
    expect(continued.run.id).toBe(created.run.id);
    expect(continued.message.source).toBe('CONTINUE_COMMAND');
    expect(continued.continuationQueued).toBe(true);

    const status = await server.inject({
      method: 'GET',
      url: `/api/coordinator-v2/runs/${created.run.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(status.statusCode).toBe(200);
    const statusBody = JSON.parse(status.payload);
    expect(statusBody.run.messages.map((message: any) => message.source)).toContain('CONTINUE_COMMAND');
    expect(statusBody.run.workerTasks.map((task: any) => task.state)).toEqual(expect.arrayContaining(['RUNNING', 'QUEUED']));

    const logs = await server.inject({
      method: 'GET',
      url: `/api/coordinator-v2/runs/${created.run.id}/logs?tail=20`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logs.statusCode).toBe(200);
    const logsBody = JSON.parse(logs.payload);
    expect(logsBody.logs.map((log: any) => log.event)).toEqual(
      expect.arrayContaining(['coordinator_v2.run.created', 'coordinator_v2.backend.parent_created', 'coordinator_v2.run.continued'])
    );
    expect(JSON.stringify(logsBody)).not.toMatch(/Bearer|sk-/);
  });

  it('requires authentication for V2 local/API access', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/coordinator-v2/runs',
      payload: { question: 'auth required' },
    });
    expect(res.statusCode).toBe(401);
  });
});
