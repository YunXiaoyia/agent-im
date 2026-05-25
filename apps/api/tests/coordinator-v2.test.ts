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
    expect(created.run.stage).toBe('REVIEWING');
    expect(created.run.state).toBe('COMPLETED');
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
    expect(statusBody.run.workerTasks.every((task: any) => task.state === 'COMPLETED')).toBe(true);
    expect(statusBody.run.finalReportDocumentId).toBeTruthy();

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

describe('Coordinator V2 US2 parallel worker execution and report synthesis', () => {
  let token: string;

  beforeAll(async () => {
    token = await registerAndLogin(`coord_v2_us2_${Date.now()}`);
  });

  it('dispatches flat independent workers, uses separate validation worker, and synthesizes a final report', async () => {
    const create = await server.inject({
      method: 'POST',
      url: '/api/coordinator-v2/runs',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        question: 'Plan three independent mock tasks and validate them',
        backend: 'mock',
        providers: ['mock'],
        interactive: false,
        mockScenario: 'success',
      },
    });
    expect(create.statusCode).toBe(201);
    const run = JSON.parse(create.payload).run;
    expect(run.workerTasks).toHaveLength(3);
    expect(run.workerTasks.every((task: any) => task.backendTaskId)).toBe(true);
    expect(new Set(run.workerTasks.map((task: any) => task.assignee)).size).toBe(3);
    const validation = run.workerTasks.find((task: any) => task.role === 'validation');
    const implementation = run.workerTasks.find((task: any) => task.role === 'implementation');
    expect(validation.assignee).not.toBe(implementation.assignee);
    expect(run.workerTasks.every((task: any) => task.resultSummary)).toBe(true);
    expect(run.finalReportDocumentId).toBeTruthy();
    const finalReport = run.documents.find((document: any) => document.type === 'FINAL_REPORT');
    expect(finalReport.content).toContain('Coordinator synthesis');
    expect(finalReport.provenance.rawWorkerOutputConcatenated).toBe(false);

    const report = await server.inject({
      method: 'GET',
      url: `/api/coordinator-v2/runs/${run.id}/report`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(report.statusCode).toBe(200);
    const reportBody = JSON.parse(report.payload).report;
    expect(reportBody.artifacts.map((artifact: any) => artifact.type)).toContain('FINAL_REPORT');
    expect(reportBody.workerSummaries).toHaveLength(3);
  });

  it('converts backend unavailability into a visible blocked run', async () => {
    const create = await server.inject({
      method: 'POST',
      url: '/api/coordinator-v2/runs',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        question: 'Backend unavailable fixture',
        backend: 'mock',
        providers: ['mock'],
        interactive: false,
        mockScenario: 'backend-unavailable',
      },
    });
    expect(create.statusCode).toBe(201);
    const run = JSON.parse(create.payload).run;
    expect(run.state).toBe('BLOCKED');
    expect(run.errorCode).toBe('BACKEND_UNAVAILABLE');
    expect(run.blockedReason).toContain('unavailable');
  });

  it('marks timed-out worker tasks and keeps a partial synthesized report', async () => {
    const create = await server.inject({
      method: 'POST',
      url: '/api/coordinator-v2/runs',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        question: 'Timeout fixture',
        backend: 'mock',
        providers: ['mock'],
        interactive: false,
        timeoutMs: 1,
        mockScenario: 'timeout',
      },
    });
    expect(create.statusCode).toBe(201);
    const run = JSON.parse(create.payload).run;
    expect(run.state).toBe('PARTIAL');
    expect(run.workerTasks.map((task: any) => task.state)).toContain('TIMED_OUT');
    expect(run.finalReportDocumentId).toBeTruthy();
  });
});

describe('Coordinator V2 US3 partial failure, conflicts, and human gates', () => {
  let token: string;

  beforeAll(async () => {
    token = await registerAndLogin(`coord_v2_us3_${Date.now()}`);
  });

  it('preserves successful worker results when a mock worker partially fails', async () => {
    const create = await server.inject({
      method: 'POST',
      url: '/api/coordinator-v2/runs',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        question: 'Mock partial failure scenario',
        backend: 'mock',
        providers: ['mock'],
        interactive: false,
        mockScenario: 'partial-failure',
      },
    });
    expect(create.statusCode).toBe(201);
    const run = JSON.parse(create.payload).run;
    expect(run.state).toBe('PARTIAL');
    expect(run.workerTasks.map((task: any) => task.state)).toContain('FAILED');
    expect(run.workerTasks.some((task: any) => task.state === 'COMPLETED' && task.resultSummary)).toBe(true);
    expect(run.finalReportDocumentId).toBeTruthy();
  });

  it('creates conflict gates and answers them through the explicit continuation path', async () => {
    const create = await server.inject({
      method: 'POST',
      url: '/api/coordinator-v2/runs',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        question: 'Mock conflict scenario',
        backend: 'mock',
        providers: ['mock'],
        interactive: false,
        mockScenario: 'conflict',
      },
    });
    expect(create.statusCode).toBe(201);
    const run = JSON.parse(create.payload).run;
    expect(run.state).toBe('CONFLICTED');
    expect(run.conflictSummary).toContain('disagree');
    expect(run.humanGates).toHaveLength(1);
    expect(run.humanGates[0]).toMatchObject({ type: 'CONFLICT', status: 'OPEN' });
    const completedCount = run.workerTasks.filter((task: any) => task.state === 'COMPLETED').length;

    const answer = await server.inject({
      method: 'POST',
      url: `/api/coordinator-v2/runs/${run.id}/gates/${run.humanGates[0].id}/answer`,
      headers: { authorization: `Bearer ${token}` },
      payload: { text: 'Use the implementation recommendation and continue' },
    });
    expect(answer.statusCode).toBe(200);
    const answered = JSON.parse(answer.payload);
    expect(answered.gate.status).toBe('ANSWERED');
    expect(answered.continuationQueued).toBe(false);
    expect(answered.run.state).toBe('COMPLETED');
    expect(answered.run.workerTasks.filter((task: any) => task.state === 'COMPLETED')).toHaveLength(completedCount);
    expect(answered.run.messages.map((message: any) => message.source)).toContain('HUMAN_GATE_ANSWER');
  });

  it('opens missing-info gates, allows continue to resume, and redacts gate/backend logs', async () => {
    const create = await server.inject({
      method: 'POST',
      url: '/api/coordinator-v2/runs',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        question: 'Mock missing information gate',
        backend: 'mock',
        providers: ['mock'],
        interactive: false,
        mockScenario: 'gate',
      },
    });
    expect(create.statusCode).toBe(201);
    const run = JSON.parse(create.payload).run;
    expect(run.state).toBe('BLOCKED');
    expect(run.humanGates[0]).toMatchObject({ type: 'MISSING_INFO', status: 'OPEN' });

    const continuation = await server.inject({
      method: 'POST',
      url: `/api/coordinator-v2/runs/${run.id}/continue`,
      headers: { authorization: `Bearer ${token}` },
      payload: { text: 'Queue operator context while blocked' },
    });
    expect(continuation.statusCode).toBe(200);
    expect(JSON.parse(continuation.payload).nextAction).toBe('RESUME_NOW');

    const answer = await server.inject({
      method: 'POST',
      url: `/api/coordinator-v2/runs/${run.id}/gates/${run.humanGates[0].id}/answer`,
      headers: { authorization: `Bearer ${token}` },
      payload: { text: 'Use option A with token sk-test-secret-value' },
    });
    expect(answer.statusCode).toBe(200);

    const logs = await server.inject({
      method: 'GET',
      url: `/api/coordinator-v2/runs/${run.id}/logs?tail=50`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logs.statusCode).toBe(200);
    const logsText = logs.payload;
    expect(logsText).toContain('coordinator_v2.gate.answered');
    expect(logsText).not.toContain('sk-test-secret-value');
  });
});

describe('Coordinator V2 US4 cancellation and recovery reporting', () => {
  let token: string;

  beforeAll(async () => {
    token = await registerAndLogin(`coord_v2_us4_${Date.now()}`);
  });

  it('cancels queued/running worker tasks, preserves completed outputs, and logs backend attempts', async () => {
    const create = await server.inject({
      method: 'POST',
      url: '/api/coordinator-v2/runs',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        question: 'Mock long running task',
        backend: 'mock',
        providers: ['mock'],
        interactive: false,
        mockScenario: 'long-running',
      },
    });
    expect(create.statusCode).toBe(201);
    const run = JSON.parse(create.payload).run;
    expect(run.state).toBe('RUNNING');
    expect(run.workerTasks.map((task: any) => task.state)).toContain('RUNNING');

    const cancel = await server.inject({
      method: 'POST',
      url: `/api/coordinator-v2/runs/${run.id}/cancel`,
      headers: { authorization: `Bearer ${token}` },
      payload: { reason: 'operator requested stop' },
    });
    expect(cancel.statusCode).toBe(200);
    const canceled = JSON.parse(cancel.payload).run;
    expect(canceled.state).toBe('CANCELED');
    expect(canceled.workerTasks.some((task: any) => task.state === 'COMPLETED' && task.resultSummary)).toBe(true);
    expect(canceled.workerTasks.some((task: any) => task.state === 'CANCELED' && task.failureReason === 'operator requested stop')).toBe(true);

    const logs = await server.inject({
      method: 'GET',
      url: `/api/coordinator-v2/runs/${run.id}/logs?tail=50`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logs.statusCode).toBe(200);
    const events = JSON.parse(logs.payload).logs.map((log: any) => log.event);
    expect(events).toContain('coordinator_v2.backend.cancel_attempted');
    expect(events).toContain('coordinator_v2.run.canceled');

    const report = await server.inject({
      method: 'GET',
      url: `/api/coordinator-v2/runs/${run.id}/report`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(report.statusCode).toBe(200);
    const reportBody = JSON.parse(report.payload).report;
    expect(reportBody.workerSummaries.map((worker: any) => worker.state)).toContain('CANCELED');
  });

  it('keeps timed-out tasks distinguishable from canceled tasks in reports', async () => {
    const create = await server.inject({
      method: 'POST',
      url: '/api/coordinator-v2/runs',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        question: 'Timeout remains timeout',
        backend: 'mock',
        providers: ['mock'],
        interactive: false,
        timeoutMs: 1,
        mockScenario: 'timeout',
      },
    });
    expect(create.statusCode).toBe(201);
    const run = JSON.parse(create.payload).run;
    expect(run.workerTasks.map((task: any) => task.state)).toContain('TIMED_OUT');

    const cancel = await server.inject({
      method: 'POST',
      url: `/api/coordinator-v2/runs/${run.id}/cancel`,
      headers: { authorization: `Bearer ${token}` },
      payload: { reason: 'cancel after timeout' },
    });
    expect(cancel.statusCode).toBe(200);
    const canceled = JSON.parse(cancel.payload).run;
    expect(canceled.workerTasks.map((task: any) => task.state)).toContain('TIMED_OUT');
  });
});
