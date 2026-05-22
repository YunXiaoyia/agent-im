import { create } from 'zustand';

export interface Thread {
  id: string;
  type: string;
  name: string | null;
  createdAt: string;
  updatedAt: string;
  members: ThreadMember[];
}

export interface ThreadMember {
  id: string;
  threadId: string;
  userId: string;
  user: User;
  joinedAt: string;
}

export interface User {
  id: string;
  username: string;
  nickname: string | null;
  type: string;
  status: string;
  createdAt: string;
}

export interface Message {
  id: string;
  threadId: string;
  senderId: string;
  sender: User;
  type: string;
  content: string;
  mentions: string[];
  createdAt: string;
}

interface ChatState {
  threads: Thread[];
  currentThread: Thread | null;
  messages: Message[];
  onlineUsers: User[];
  users: User[];
  agents: Agent[];
  typingAgents: Record<string, { agentId: string; agentName: string }[]>;
  streamChunks: Record<string, string>;
  setThreads: (threads: Thread[]) => void;
  setCurrentThread: (thread: Thread | null) => void;
  setMessages: (messages: Message[]) => void;
  addMessage: (message: Message) => void;
  updateMessage: (messageId: string, content: string) => void;
  appendStreamChunk: (messageId: string, chunk: string) => void;
  setOnlineUsers: (users: User[]) => void;
  setUsers: (users: User[]) => void;
  setAgents: (agents: Agent[]) => void;
  setTypingAgents: (threadId: string, agents: { agentId: string; agentName: string }[]) => void;
  upsertMessage: (message: Message) => void;
  clearStreamChunk: (messageId: string) => void;
  removeMessage: (messageId: string) => void;
}

export interface Agent {
  id: string;
  username: string;
  nickname: string | null;
  type: string;
  status: string;
  createdAt: string;
  config: {
    id?: string;
    userId?: string;
    role: string;
    provider: string;
    model: string;
    systemPrompt?: string | null;
    parameters?: Record<string, unknown> | null;
    createdAt?: string;
    updatedAt?: string;
  } | null;
  skills: { id: string; name: string; description: string | null; handler: string; createdAt: string }[];
}

export const useChatStore = create<ChatState>((set) => ({
  threads: [],
  currentThread: null,
  messages: [],
  onlineUsers: [],
  users: [],
  agents: [],
  typingAgents: {},
  streamChunks: {},
  setThreads: (threads) => set({ threads }),
  setCurrentThread: (thread) => set({ currentThread: thread, messages: [] }),
  setMessages: (messages) => set({ messages }),
  addMessage: (message) => set((state) => ({ messages: [...state.messages, message] })),
  upsertMessage: (message) =>
    set((state) => {
      const existingIndex = state.messages.findIndex((item) => item.id === message.id);
      if (existingIndex === -1) {
        return { messages: [...state.messages, message] };
      }

      const next = [...state.messages];
      next[existingIndex] = message;
      return { messages: next };
    }),
  updateMessage: (messageId, content) =>
    set((state) => ({
      messages: state.messages.map((m) => (m.id === messageId ? { ...m, content } : m)),
    })),
  appendStreamChunk: (messageId, chunk) =>
    set((state) => ({
      streamChunks: { ...state.streamChunks, [messageId]: (state.streamChunks[messageId] || '') + chunk },
    })),
  setOnlineUsers: (users) => set({ onlineUsers: users }),
  setUsers: (users) => set({ users }),
  setAgents: (agents) => set({ agents }),
  setTypingAgents: (threadId, agents) =>
    set((state) => ({
      typingAgents: { ...state.typingAgents, [threadId]: agents },
    })),
  clearStreamChunk: (messageId) =>
    set((state) => {
      const copy = { ...state.streamChunks };
      delete copy[messageId];
      return { streamChunks: copy };
    }),
  removeMessage: (messageId) =>
    set((state) => ({
      messages: state.messages.filter((message) => message.id !== messageId),
    })),
}));
