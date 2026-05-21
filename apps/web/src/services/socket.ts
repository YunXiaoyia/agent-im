import { io, Socket } from 'socket.io-client';
import { useChatStore } from '../store/chatStore';
import { useAuthStore } from '../store/authStore';

let socket: Socket | null = null;

export function getSocket(): Socket | null {
  return socket;
}

export function connectSocket() {
  const token = useAuthStore.getState().token;
  if (!token) return;

  if (socket) {
    socket.disconnect();
  }

  socket = io({
    auth: { token },
    transports: ['websocket'],
  });

  socket.on('connect', () => {
    console.log('[Socket] connected');
  });

  socket.on('disconnect', () => {
    console.log('[Socket] disconnected');
  });

  socket.on('message:new', (message) => {
    const currentThread = useChatStore.getState().currentThread;
    if (currentThread && message.threadId === currentThread.id) {
      useChatStore.getState().addMessage(message);
    }
  });

  socket.on('message:stream', ({ messageId, chunk }) => {
    const currentThread = useChatStore.getState().currentThread;
    if (currentThread) {
      useChatStore.getState().appendStreamChunk(messageId, chunk);
    }
  });

  socket.on('agent:typing', ({ agentId, agentName, threadId }) => {
    const currentThread = useChatStore.getState().currentThread;
    if (currentThread && threadId === currentThread.id) {
      const current = useChatStore.getState().typingAgents[threadId] || [];
      if (!current.find((a) => a.agentId === agentId)) {
        useChatStore.getState().setTypingAgents(threadId, [...current, { agentId, agentName }]);
      }
    }
  });

  socket.on('user:status', ({ userId, status }) => {
    const onlineUsers = useChatStore.getState().onlineUsers;
    const updated = onlineUsers.map((u) => (u.id === userId ? { ...u, status } : u));
    useChatStore.getState().setOnlineUsers(updated);
  });

  socket.on('agent:a2a', ({ fromAgentId, toAgentId, threadId, content }) => {
    console.log('[Socket] A2A handoff', { fromAgentId, toAgentId, threadId, content });
  });

  socket.on('error', ({ code, message }) => {
    console.error('[Socket] error', code, message);
  });
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

export function joinThread(threadId: string) {
  if (socket) {
    socket.emit('thread:join', { threadId });
  }
}

export function leaveThread(threadId: string) {
  if (socket) {
    socket.emit('thread:leave', { threadId });
    const current = useChatStore.getState().typingAgents[threadId] || [];
    if (current.length > 0) {
      useChatStore.getState().setTypingAgents(threadId, []);
    }
  }
}

export function sendMessage(threadId: string, content: string, mentions?: string[]) {
  if (socket) {
    socket.emit('message:send', { threadId, content, mentions });
  }
}

export function sendTyping(threadId: string) {
  if (socket) {
    socket.emit('typing', { threadId });
  }
}
