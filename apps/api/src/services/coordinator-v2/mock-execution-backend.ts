import { BackendTaskSnapshot, CreateContinuationTaskInput, CreateHumanInputTaskInput, CreateParentTaskInput, CreateWorkerTaskInput, ExecutionBackend } from './execution-backend';

export interface MockExecutionBackendOptions {
  available?: boolean;
  fixture?: 'success' | 'failure' | 'conflict' | 'gate' | 'timeout' | 'cancellation' | 'backend-unavailable';
}

export class MockExecutionBackend implements ExecutionBackend {
  readonly id = 'mock' as const;
  private readonly snapshots = new Map<string, BackendTaskSnapshot>();

  constructor(private readonly options: MockExecutionBackendOptions = {}) {}

  async health(): Promise<{ available: boolean; message?: string }> {
    const available = this.options.available !== false && this.options.fixture !== 'backend-unavailable';
    return { available, message: available ? 'mock backend available' : 'mock backend unavailable fixture' };
  }

  async createParentTask(input: CreateParentTaskInput): Promise<BackendTaskSnapshot> {
    await this.assertAvailable();
    return this.store({
      backend: this.id,
      backendTaskId: `mock_parent_${input.runId}`,
      role: 'PARENT',
      state: 'QUEUED',
      summary: input.title,
      updatedAt: new Date().toISOString(),
    });
  }

  async createWorkerTasks(inputs: CreateWorkerTaskInput[]): Promise<BackendTaskSnapshot[]> {
    await this.assertAvailable();
    return inputs.map((input, index) => {
      const state = this.fixtureState(index);
      return this.store({
        backend: this.id,
        backendTaskId: `mock_worker_${input.workerTaskId}`,
        role: 'WORKER',
        state,
        assignee: input.assignee,
        parentBackendTaskId: input.parentBackendTaskId,
        summary: `${input.title}: ${state}`,
        result: state === 'COMPLETED' ? { summary: `Mock result for ${input.title}` } : undefined,
        blockedReason: state === 'BLOCKED' ? 'Mock backend blocked fixture' : undefined,
        failureReason: state === 'FAILED' ? 'Mock backend failure fixture' : undefined,
        updatedAt: new Date().toISOString(),
      });
    });
  }

  async createHumanInputTask(input: CreateHumanInputTaskInput): Promise<BackendTaskSnapshot> {
    await this.assertAvailable();
    return this.store({
      backend: this.id,
      backendTaskId: `mock_gate_${input.gateId}`,
      role: 'HUMAN_INPUT',
      state: 'BLOCKED',
      parentBackendTaskId: input.parentBackendTaskId,
      summary: input.question,
      blockedReason: input.context,
      updatedAt: new Date().toISOString(),
    });
  }

  async createContinuationTask(input: CreateContinuationTaskInput): Promise<BackendTaskSnapshot> {
    await this.assertAvailable();
    return this.store({
      backend: this.id,
      backendTaskId: `mock_continuation_${input.runId}_${Date.now()}`,
      role: 'CONTINUATION',
      state: 'QUEUED',
      parentBackendTaskId: input.parentBackendTaskId,
      summary: input.body.slice(0, 120),
      updatedAt: new Date().toISOString(),
    });
  }

  async syncTask(backendTaskId: string): Promise<BackendTaskSnapshot> {
    const snapshot = this.snapshots.get(backendTaskId);
    if (!snapshot) {
      throw new Error(`Mock backend task ${backendTaskId} was not found`);
    }
    return snapshot;
  }

  async syncRun(_runId: string, backendTaskIds: string[]): Promise<BackendTaskSnapshot[]> {
    return Promise.all(backendTaskIds.map((id) => this.syncTask(id)));
  }

  async logs(backendTaskId: string, tail = 100) {
    return [
      {
        backendTaskId,
        level: 'INFO' as const,
        message: 'Mock backend task log',
        at: new Date().toISOString(),
        metadata: { tail },
      },
    ];
  }

  async cancel(backendTaskId: string, reason?: string): Promise<{ success: boolean; message: string }> {
    const snapshot = this.snapshots.get(backendTaskId);
    if (!snapshot) {
      return { success: false, message: 'Mock backend task not found' };
    }
    this.store({ ...snapshot, state: 'CANCELED', summary: reason || snapshot.summary, updatedAt: new Date().toISOString() });
    return { success: true, message: 'Mock backend task canceled' };
  }

  private fixtureState(index: number): BackendTaskSnapshot['state'] {
    switch (this.options.fixture) {
      case 'failure':
        return index === 0 ? 'FAILED' : 'COMPLETED';
      case 'conflict':
      case 'gate':
        return index === 0 ? 'BLOCKED' : 'COMPLETED';
      case 'timeout':
        return index === 0 ? 'TIMED_OUT' : 'COMPLETED';
      case 'cancellation':
        return 'RUNNING';
      default:
        return index % 2 === 0 ? 'RUNNING' : 'QUEUED';
    }
  }

  private store(snapshot: BackendTaskSnapshot): BackendTaskSnapshot {
    this.snapshots.set(snapshot.backendTaskId, snapshot);
    return snapshot;
  }

  private async assertAvailable(): Promise<void> {
    const health = await this.health();
    if (!health.available) {
      throw new Error(health.message || 'Mock backend unavailable');
    }
  }
}
