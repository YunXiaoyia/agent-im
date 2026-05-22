import { io, Socket } from 'socket.io-client';
import { useChatStore } from '../store/chatStore';
import { useAuthStore } from '../store/authStore';

let socket: Socket | null = null;

function updateThreadMemberStatus<T extends { members: Array<{ userId: string; user: { status: string } }> }>(
  thread: T,
  resolveStatus: (userId: string) => string
): T {
  return {
    ...thread,
    members: thread.members.map((member) => ({
      ...member,
      user: {
        ...member.user,
        status: resolveStatus(member.userId),
      },
    })),
  };
}

function syncPresenceState(onlineUserIds: string[]) {
  const onlineSet = new Set(onlineUserIds);

  useChatStore.setState((state) => {
    const resolveStatus = (userId: string) => (onlineSet.has(userId) ? 'ONLINE' : 'OFFLINE');
    const users = state.users.map((user) => ({
      ...user,
      status: resolveStatus(user.id),
    }));

    return {
      users,
      onlineUsers: users.filter((user) => user.status === 'ONLINE'),
      threads: state.threads.map((thread) => updateThreadMemberStatus(thread, resolveStatus)),
      currentThread: state.currentThread ? updateThreadMemberStatus(state.currentThread, resolveStatus) : null,
      messages: state.messages.map((message) => ({
        ...message,
        sender: {
          ...message.sender,
          status: resolveStatus(message.senderId),
        },
      })),
    };
  });
}

function applyUserStatusUpdate(userId: string, status: string) {
  useChatStore.setState((state) => {
    const users = state.users.map((user) => (user.id === userId ? { ...user, status } : user));
    const resolveStatus = (targetUserId: string) => {
      if (targetUserId === userId) {
        return status;
      }

      const existingUser = users.find((user) => user.id === targetUserId);
      return existingUser?.status ?? 'OFFLINE';
    };

    const onlineUsers = users.length > 0
      ? users.filter((user) => user.status === 'ONLINE')
      : state.onlineUsers
        .map((user) => (user.id === userId ? { ...user, status } : user))
        .filter((user) => user.status === 'ONLINE');

    return {
      users,
      onlineUsers,
      threads: state.threads.map((thread) => updateThreadMemberStatus(thread, resolveStatus)),
      currentThread: state.currentThread ? updateThreadMemberStatus(state.currentThread, resolveStatus) : null,
      messages: state.messages.map((message) => ({
        ...message,
        sender: {
          ...message.sender,
          status: resolveStatus(message.senderId),
        },
      })),
    };
  });
}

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
      useChatStore.getState().upsertMessage(message);
      useChatStore.getState().clearStreamChunk(message.id);
    }
  });

  socket.on('message:stream', ({ messageId, chunk, mode }) => {
    const currentThread = useChatStore.getState().currentThread;
    if (currentThread) {
      useChatStore.getState().appendStreamChunk(messageId, chunk, mode);
    }
  });

  socket.on('agent:typing', ({ agentId, agentName, threadId, active }) => {
    const currentThread = useChatStore.getState().currentThread;
    if (currentThread && threadId === currentThread.id) {
      const current = useChatStore.getState().typingAgents[threadId] || [];
      if (active && !current.find((a) => a.agentId === agentId)) {
        useChatStore.getState().setTypingAgents(threadId, [...current, { agentId, agentName }]);
      } else if (!active) {
        useChatStore.getState().setTypingAgents(
          threadId,
          current.filter((agent) => agent.agentId !== agentId)
        );
      }
    }
  });

  socket.on('user:status', ({ userId, status }) => {
    applyUserStatusUpdate(userId, status);
  });

  socket.on('presence:sync', ({ onlineUserIds }) => {
    syncPresenceState(onlineUserIds);
  });

  socket.on('agent:a2a', ({ fromAgentId, toAgentId, threadId, content }) => {
    console.log('[Socket] A2A handoff', { fromAgentId, toAgentId, threadId, content });
  });

  socket.on('invocation:update', ({ invocation }) => {
    if (!invocation.placeholderMessageId) {
      return;
    }

    if (['COMPLETED', 'FAILED', 'TIMED_OUT', 'CANCELED'].includes(invocation.state)) {
      useChatStore.getState().clearStreamChunk(invocation.placeholderMessageId);
      if (['FAILED', 'TIMED_OUT', 'CANCELED'].includes(invocation.state)) {
        useChatStore.getState().removeMessage(invocation.placeholderMessageId);
      }
      const current = useChatStore.getState().typingAgents[invocation.threadId] || [];
      if (current.length > 0) {
        useChatStore.getState().setTypingAgents(
          invocation.threadId,
          current.filter((agent) => agent.agentId !== invocation.agentUserId)
        );
      }
    }
  });

  socket.on('collaboration:update', ({ collaboration }) => {
    useChatStore.getState().upsertCollaboration(collaboration);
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

export function sendMessage(threadId: string, content: string, mentions?: string[], clientRequestId?: string) {
  if (socket) {
    socket.emit('message:send', { threadId, content, mentions, clientRequestId });
  }
}

export function cancelAgentInvocation(invocationId: string) {
  if (socket) {
    socket.emit('invocation:cancel', { invocationId });
  }
}

export function sendTyping(threadId: string) {
  if (socket) {
    socket.emit('typing', { threadId });
  }
}
