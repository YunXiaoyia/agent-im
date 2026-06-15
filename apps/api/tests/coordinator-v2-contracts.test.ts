import { describe, expect, it } from 'vitest';
import {
  CoordinatorRunV2Stage,
  CoordinatorRunV2State,
  CoordinatorV2UpdatePayload,
  RunMessageV2Role,
  RunMessageV2Source,
  SddDocumentStatus,
  SddDocumentType,
  V2FallbackState,
  WorkerTaskV2State,
} from '@agent-im/shared';
import { redactCoordinatorV2Value } from '../src/services/coordinator-v2/coordinator-v2-logs';

describe('Coordinator V2 shared contracts', () => {
  it('defines stable DTO enum values for runs, documents, workers, messages, and fallback', () => {
    expect(CoordinatorRunV2Stage.DRAFTING_SPEC).toBe('DRAFTING_SPEC');
    expect(CoordinatorRunV2State.COMPLETED).toBe('COMPLETED');
    expect(V2FallbackState.DISALLOWED).toBe('DISALLOWED');
    expect(RunMessageV2Role.USER).toBe('USER');
    expect(RunMessageV2Source.CONTINUE_COMMAND).toBe('CONTINUE_COMMAND');
    expect(SddDocumentType.FINAL_REPORT).toBe('FINAL_REPORT');
    expect(SddDocumentStatus.GENERATED).toBe('GENERATED');
    expect(WorkerTaskV2State.QUEUED).toBe('QUEUED');
  });

  it('types read-only update events around the V2 run DTO', () => {
    const payload: CoordinatorV2UpdatePayload = {
      run: {
        id: 'run-v2-contract',
        createdById: null,
        question: 'contract',
        stage: CoordinatorRunV2Stage.DRAFTING_SPEC,
        state: CoordinatorRunV2State.DRAFTING_SPEC,
        providerList: ['mock'],
        primaryProvider: 'mock',
        fallbackAllowed: false,
        fallbackState: V2FallbackState.NONE,
        interactiveDefault: true,
        currentRound: 1,
        executionBackend: 'mock',
        backendParentTaskId: null,
        sddDocumentRoot: null,
        finalReportDocumentId: null,
        errorCode: null,
        errorMessage: null,
        blockedReason: null,
        conflictSummary: null,
        canceledById: null,
        timeoutMs: null,
        createdAt: new Date(0).toISOString(),
        updatedAt: new Date(0).toISOString(),
        startedAt: null,
        finishedAt: null,
        canceledAt: null,
        documents: [],
        workerTasks: [],
        humanGates: [],
        messages: [],
        backendMappings: [],
      },
      changed: ['run', 'document', 'task', 'backend', 'provider'],
    };

    expect(payload.changed).toContain('run');
    expect(payload.run.providerList).toEqual(['mock']);
  });

  it('redacts provider secrets from V2 log text and metadata', () => {
    const redacted = redactCoordinatorV2Value({
      message: 'authorization: Bearer jwt.header.signature api_key=qwen-secret secret=deepseek-secret',
      nested: {
        apiKey: 'dashscope-secret',
        token: 'deepseek-token',
        safe: 'visible',
      },
    });

    expect(JSON.stringify(redacted)).not.toContain('qwen-secret');
    expect(JSON.stringify(redacted)).not.toContain('deepseek-secret');
    expect(JSON.stringify(redacted)).not.toContain('dashscope-secret');
    expect(JSON.stringify(redacted)).not.toContain('deepseek-token');
    expect(JSON.stringify(redacted)).toContain('visible');
  });
});
