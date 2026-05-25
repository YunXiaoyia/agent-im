import { describe, expect, it } from 'vitest';
import { HermesExecutionBackend } from '../src/services/coordinator-v2/hermes-execution-backend';
import { MockExecutionBackend } from '../src/services/coordinator-v2/mock-execution-backend';

describe('Coordinator V2 execution backend contracts', () => {
  it('creates parent and worker task snapshots with deterministic mock backend mappings', async () => {
    const backend = new MockExecutionBackend();
    const parent = await backend.createParentTask({
      runId: 'run-v2-backend',
      title: 'parent',
      body: 'body',
      provider: 'mock',
      metadata: {},
    });
    const workers = await backend.createWorkerTasks([
      {
        runId: 'run-v2-backend',
        workerTaskId: 'worker-one',
        parentBackendTaskId: parent.backendTaskId,
        title: 'worker',
        body: 'body',
        provider: 'mock',
        dependsOnBackendTaskIds: [],
        idempotencyKey: 'worker-one',
        metadata: {},
      },
    ]);

    expect(parent.backendTaskId).toBe('mock_parent_run-v2-backend');
    expect(workers[0]).toMatchObject({
      backend: 'mock',
      backendTaskId: 'mock_worker_worker-one',
      role: 'WORKER',
      parentBackendTaskId: parent.backendTaskId,
    });
  });

  it('maps Hermes-style statuses into V2 backend states', () => {
    const backend = new HermesExecutionBackend();
    expect(backend.mapHermesStatus('ready')).toBe('QUEUED');
    expect(backend.mapHermesStatus('running')).toBe('RUNNING');
    expect(backend.mapHermesStatus('done')).toBe('COMPLETED');
    expect(backend.mapHermesStatus('crashed')).toBe('FAILED');
    expect(backend.mapHermesStatus('timed_out')).toBe('TIMED_OUT');
    expect(backend.mapHermesStatus('archived_by_cancel')).toBe('CANCELED');
  });

  it('exposes backend unavailable fixture without silent success', async () => {
    const backend = new MockExecutionBackend({ fixture: 'backend-unavailable' });
    await expect(
      backend.createParentTask({
        runId: 'run-v2-backend-unavailable',
        title: 'parent',
        body: 'body',
        provider: 'mock',
        metadata: {},
      })
    ).rejects.toThrow(/unavailable/);
  });

  it('records cancellation attempts for unfinished mock backend tasks', async () => {
    const backend = new MockExecutionBackend({ fixture: 'cancellation' });
    const parent = await backend.createParentTask({
      runId: 'run-v2-cancel',
      title: 'parent',
      body: 'body',
      provider: 'mock',
      metadata: {},
    });
    const [worker] = await backend.createWorkerTasks([
      {
        runId: 'run-v2-cancel',
        workerTaskId: 'worker-cancel',
        parentBackendTaskId: parent.backendTaskId,
        title: 'worker',
        body: 'body',
        provider: 'mock',
        dependsOnBackendTaskIds: [],
        idempotencyKey: 'worker-cancel',
        metadata: {},
      },
    ]);
    const result = await backend.cancel(worker.backendTaskId, 'operator stop');
    expect(result.success).toBe(true);
    expect((await backend.syncTask(worker.backendTaskId)).state).toBe('CANCELED');
  });
});
