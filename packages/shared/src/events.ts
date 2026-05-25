import type {
  CollaborationTaskMetadata,
  CollaborationTriggerType,
  CoordinatorRunV2DTO,
  HumanGateV2DTO,
  RunLogV2DTO,
  RunMessageV2DTO,
  UserStatus,
} from './types';

export interface CoordinatorV2UpdatePayload {
  run: CoordinatorRunV2DTO;
  changed: Array<'run' | 'document' | 'task' | 'gate' | 'backend' | 'provider' | 'report'>;
}

export interface CoordinatorV2MessagePayload {
  runId: string;
  message: RunMessageV2DTO;
}

export interface CoordinatorV2LogPayload {
  runId: string;
  log: RunLogV2DTO;
}

export interface CoordinatorV2GatePayload {
  runId: string;
  gate: HumanGateV2DTO;
}

export interface ServerToClientEvents {
  'message:new': (message: import('./types').MessageDTO) => void;
  'message:stream': (payload: { invocationId: string; messageId: string; threadId: string; agentId: string; chunk: string; mode?: 'append' | 'replace' }) => void;
  'agent:typing': (payload: { invocationId: string; agentId: string; agentName: string; threadId: string; active: boolean }) => void;
  'user:status': (payload: { userId: string; status: UserStatus }) => void;
  'presence:sync': (payload: { onlineUserIds: string[] }) => void;
  'agent:a2a': (payload: { fromAgentId: string; toAgentId: string; threadId: string; content: string }) => void;
  'invocation:update': (payload: { invocation: import('./types').AgentInvocationDTO }) => void;
  'collaboration:update': (payload: { collaboration: import('./types').CollaborationRunDTO }) => void;
  'coordinator-v2:update': (payload: CoordinatorV2UpdatePayload) => void;
  'coordinator-v2:message': (payload: CoordinatorV2MessagePayload) => void;
  'coordinator-v2:log': (payload: CoordinatorV2LogPayload) => void;
  'coordinator-v2:gate': (payload: CoordinatorV2GatePayload) => void;
  'error': (payload: { code: string; message: string }) => void;
}

export interface ClientToServerEvents {
  'thread:join': (payload: { threadId: string }) => void;
  'thread:leave': (payload: { threadId: string }) => void;
  'message:send': (payload: { threadId: string; content: string; mentions?: string[]; clientRequestId?: string }) => void;
  'invocation:cancel': (payload: { invocationId: string }) => void;
  'collaboration:start': (payload: {
    threadId: string;
    targets: string[];
    question: string;
    callbackTo: string;
    context?: string;
    triggerType: CollaborationTriggerType;
    searchEvidenceRefs?: string[];
    overrideReason?: string;
    idempotencyKey?: string;
    timeoutMs?: number;
    taskMetadata?: Record<string, CollaborationTaskMetadata>;
  }) => void;
  'collaboration:cancel': (payload: { collaborationId: string }) => void;
  'typing': (payload: { threadId: string }) => void;
}

export interface InterServerEvents {
  ping: () => void;
}

export interface SocketData {
  userId: string;
  username: string;
}
