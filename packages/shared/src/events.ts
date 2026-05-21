export interface ServerToClientEvents {
  'message:new': (message: import('./types').MessageDTO) => void;
  'message:stream': (payload: { invocationId: string; messageId: string; threadId: string; agentId: string; chunk: string }) => void;
  'agent:typing': (payload: { invocationId: string; agentId: string; agentName: string; threadId: string; active: boolean }) => void;
  'user:status': (payload: { userId: string; status: import('./types').UserStatus }) => void;
  'presence:sync': (payload: { onlineUserIds: string[] }) => void;
  'agent:a2a': (payload: { fromAgentId: string; toAgentId: string; threadId: string; content: string }) => void;
  'invocation:update': (payload: { invocation: import('./types').AgentInvocationDTO }) => void;
  'collaboration:update': (payload: { collaboration: import('./types').CollaborationRunDTO }) => void;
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
    triggerType: import('./types').CollaborationTriggerType;
    searchEvidenceRefs?: string[];
    overrideReason?: string;
    idempotencyKey?: string;
    timeoutMs?: number;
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
