import { BackendTaskSnapshot, CreateContinuationTaskInput, CreateHumanInputTaskInput, CreateParentTaskInput, CreateWorkerTaskInput, ExecutionBackend } from './execution-backend';

export class HermesExecutionBackend implements ExecutionBackend {
  readonly id = 'hermes' as const;

  async health(): Promise<{ available: boolean; message?: string }> {
    const configured = process.env.HERMES_BACKEND_URL || process.env.HERMES_CLI;
    return {
      available: Boolean(configured),
      message: configured ? 'Hermes backend configured' : 'Hermes backend is not configured',
    };
  }

  async createParentTask(input: CreateParentTaskInput): Promise<BackendTaskSnapshot> {
    await this.assertAvailable();
    return this.unavailableSkeleton('PARENT', `hermes_parent_${input.runId}`, input.title);
  }

  async createWorkerTasks(inputs: CreateWorkerTaskInput[]): Promise<BackendTaskSnapshot[]> {
    await this.assertAvailable();
    return inputs.map((input) => this.unavailableSkeleton('WORKER', `hermes_worker_${input.workerTaskId}`, input.title, input.parentBackendTaskId, input.assignee));
  }

  async createHumanInputTask(input: CreateHumanInputTaskInput): Promise<BackendTaskSnapshot> {
    await this.assertAvailable();
    return this.unavailableSkeleton('HUMAN_INPUT', `hermes_gate_${input.gateId}`, input.question, input.parentBackendTaskId);
  }

  async createContinuationTask(input: CreateContinuationTaskInput): Promise<BackendTaskSnapshot> {
    await this.assertAvailable();
    return this.unavailableSkeleton('CONTINUATION', `hermes_continuation_${input.runId}_${Date.now()}`, input.body, input.parentBackendTaskId);
  }

  async syncTask(backendTaskId: string): Promise<BackendTaskSnapshot> {
    await this.assertAvailable();
    return this.unavailableSkeleton('WORKER', backendTaskId, 'Hermes adapter skeleton sync');
  }

  async syncRun(_runId: string, backendTaskIds: string[]): Promise<BackendTaskSnapshot[]> {
    return Promise.all(backendTaskIds.map((id) => this.syncTask(id)));
  }

  async logs(backendTaskId: string, tail = 100) {
    await this.assertAvailable();
    return [{ backendTaskId, level: 'INFO' as const, message: 'Hermes adapter skeleton log', at: new Date().toISOString(), metadata: { tail } }];
  }

  async cancel(_backendTaskId: string, _reason?: string): Promise<{ success: boolean; message: string }> {
    await this.assertAvailable();
    return { success: false, message: 'Hermes cancellation adapter is not implemented yet' };
  }

  mapHermesStatus(status: string): BackendTaskSnapshot['state'] {
    if (['pending_dispatch', 'todo', 'triage', 'ready'].includes(status)) return 'QUEUED';
    if (status === 'running') return 'RUNNING';
    if (status === 'done') return 'COMPLETED';
    if (status === 'blocked') return 'BLOCKED';
    if (['failed', 'crashed', 'gave_up'].includes(status)) return 'FAILED';
    if (status === 'timed_out') return 'TIMED_OUT';
    if (['canceled', 'archived_by_cancel'].includes(status)) return 'CANCELED';
    return 'BLOCKED';
  }

  normalizeUnavailableError(error: unknown): Error {
    const message = error instanceof Error ? error.message : String(error);
    return new Error(`Hermes backend unavailable: ${message}`);
  }

  private unavailableSkeleton(
    role: BackendTaskSnapshot['role'],
    backendTaskId: string,
    summary: string,
    parentBackendTaskId?: string,
    assignee?: string
  ): BackendTaskSnapshot {
    return {
      backend: this.id,
      backendTaskId,
      role,
      state: 'BLOCKED',
      summary,
      assignee,
      parentBackendTaskId,
      blockedReason: 'Hermes adapter skeleton requires concrete backend integration',
      updatedAt: new Date().toISOString(),
    };
  }

  private async assertAvailable(): Promise<void> {
    const health = await this.health();
    if (!health.available) {
      throw new Error(health.message || 'Hermes backend unavailable');
    }
  }
}
