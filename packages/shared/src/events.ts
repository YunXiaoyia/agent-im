export interface ServerToClientEvents {
  'message:new': (message: import('./types').MessageDTO) => void;
  'message:stream': (payload: { messageId: string; threadId: string; agentId: string; chunk: string }) => void;
  'agent:typing': (payload: { agentId: string; agentName: string; threadId: string }) => void;
  'user:status': (payload: { userId: string; status: import('./types').UserStatus }) => void;
  'presence:sync': (payload: { onlineUserIds: string[] }) => void;
  'agent:a2a': (payload: { fromAgentId: string; toAgentId: string; threadId: string; content: string }) => void;
  'error': (payload: { code: string; message: string }) => void;
}

export interface ClientToServerEvents {
  'thread:join': (payload: { threadId: string }) => void;
  'thread:leave': (payload: { threadId: string }) => void;
  'message:send': (payload: { threadId: string; content: string; mentions?: string[] }) => void;
  'typing': (payload: { threadId: string }) => void;
}

export interface InterServerEvents {
  ping: () => void;
}

export interface SocketData {
  userId: string;
  username: string;
}
