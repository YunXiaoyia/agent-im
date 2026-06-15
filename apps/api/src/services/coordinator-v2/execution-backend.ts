import { BackendTaskRole, BackendTaskState, ExecutionBackendId } from '@agent-im/shared';

export interface CreateParentTaskInput {
  runId: string;
  title: string;
  body: string;
  provider: string;
  metadata: Record<string, unknown>;
}

export interface CreateWorkerTaskInput {
  runId: string;
  workerTaskId: string;
  parentBackendTaskId: string;
  title: string;
  body: string;
  assignee?: string;
  provider: string;
  dependsOnBackendTaskIds: string[];
  idempotencyKey: string;
  metadata: Record<string, unknown>;
}

export interface CreateHumanInputTaskInput {
  runId: string;
  gateId: string;
  parentBackendTaskId: string;
  question: string;
  context?: string;
  metadata: Record<string, unknown>;
}

export interface CreateContinuationTaskInput {
  runId: string;
  parentBackendTaskId: string;
  body: string;
  metadata: Record<string, unknown>;
}

export interface BackendTaskSnapshot {
  backend: ExecutionBackendId;
  backendTaskId: string;
  role: BackendTaskRole;
  state: BackendTaskState;
  summary?: string;
  result?: unknown;
  blockedReason?: string;
  failureReason?: string;
  assignee?: string;
  parentBackendTaskId?: string;
  logRef?: string;
  updatedAt: string;
}

export interface BackendLogEntry {
  backendTaskId: string;
  level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
  message: string;
  at: string;
  metadata?: Record<string, unknown>;
}

export interface ExecutionBackend {
  id: ExecutionBackendId;
  health(): Promise<{ available: boolean; message?: string }>;
  createParentTask(input: CreateParentTaskInput): Promise<BackendTaskSnapshot>;
  createWorkerTasks(inputs: CreateWorkerTaskInput[]): Promise<BackendTaskSnapshot[]>;
  createHumanInputTask(input: CreateHumanInputTaskInput): Promise<BackendTaskSnapshot>;
  createContinuationTask(input: CreateContinuationTaskInput): Promise<BackendTaskSnapshot>;
  syncTask(backendTaskId: string): Promise<BackendTaskSnapshot>;
  syncRun(runId: string, backendTaskIds: string[]): Promise<BackendTaskSnapshot[]>;
  logs(backendTaskId: string, tail?: number): Promise<BackendLogEntry[]>;
  cancel(backendTaskId: string, reason?: string): Promise<{ success: boolean; message: string }>;
}

export class ExecutionBackendRegistry {
  private readonly backends = new Map<ExecutionBackendId, ExecutionBackend>();

  register(backend: ExecutionBackend): void {
    this.backends.set(backend.id, backend);
  }

  get(id: ExecutionBackendId): ExecutionBackend {
    const backend = this.backends.get(id);
    if (!backend) {
      throw new Error(`Execution backend ${id} is not registered`);
    }
    return backend;
  }

  list(): ExecutionBackend[] {
    return Array.from(this.backends.values());
  }
}

export const executionBackendRegistry = new ExecutionBackendRegistry();
