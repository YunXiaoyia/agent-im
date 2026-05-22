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
  artifacts: ArtifactSummary[];
  createdAt: string;
}

export interface CollaborationParticipant {
  id: string;
  collaborationId: string;
  targetUserId: string;
  role: string | null;
  taskTitle: string | null;
  taskPrompt: string | null;
  priority: string;
  dependsOn: string[];
  state: string;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  targetUser: User;
}

export interface CollaborationRun {
  id: string;
  threadId: string;
  initiatorId: string;
  callbackToId: string;
  question: string;
  context: string | null;
  plan: string | null;
  dispatchStrategy: string;
  triggerType: string;
  state: string;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  participants: CollaborationParticipant[];
  conflicts: Array<{
    id: string;
    type: string;
    subjectKey: string;
    state: string;
    participantIds: string[];
    details: string | null;
    createdAt: string;
    resolvedAt: string | null;
  }>;
}

export interface ArtifactSummary {
  id: string;
  threadId: string;
  messageId: string;
  kind: 'WEB' | 'DOCUMENT' | 'CODE';
  title: string;
  latestVersion: ArtifactVersion;
  versionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Artifact extends ArtifactSummary {
  versions: ArtifactVersion[];
  deployments: ArtifactDeployment[];
}

export interface ArtifactVersion {
  id: string;
  artifactId: string;
  version: number;
  title: string;
  content: string;
  contentType: string;
  metadata: Record<string, unknown> | null;
  sourceMessageId: string | null;
  createdById: string;
  createdAt: string;
}

export interface ArtifactDeployment {
  id: string;
  artifactId: string;
  versionId: string;
  threadId: string;
  actorId: string;
  status: string;
  previewUrl: string | null;
  publishedUrl: string | null;
  errorMessage: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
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
  collaborations: Record<string, CollaborationRun[]>;
  setThreads: (threads: Thread[]) => void;
  updateThread: (thread: Thread) => void;
  removeThread: (threadId: string) => void;
  setCurrentThread: (thread: Thread | null) => void;
  setMessages: (messages: Message[]) => void;
  addMessage: (message: Message) => void;
  updateMessage: (messageId: string, content: string) => void;
  appendStreamChunk: (messageId: string, chunk: string, mode?: 'append' | 'replace') => void;
  setOnlineUsers: (users: User[]) => void;
  setUsers: (users: User[]) => void;
  setAgents: (agents: Agent[]) => void;
  setTypingAgents: (threadId: string, agents: { agentId: string; agentName: string }[]) => void;
  upsertMessage: (message: Message) => void;
  clearStreamChunk: (messageId: string) => void;
  removeMessage: (messageId: string) => void;
  setCollaborations: (threadId: string, collaborations: CollaborationRun[]) => void;
  upsertCollaboration: (collaboration: CollaborationRun) => void;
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
  collaborations: {},
  setThreads: (threads) => set({ threads }),
  updateThread: (thread) =>
    set((state) => ({
      threads: state.threads.map((item) => (item.id === thread.id ? { ...item, ...thread } : item)),
      currentThread: state.currentThread?.id === thread.id ? { ...state.currentThread, ...thread } : state.currentThread,
    })),
  removeThread: (threadId) =>
    set((state) => ({
      threads: state.threads.filter((thread) => thread.id !== threadId),
      currentThread: state.currentThread?.id === threadId ? null : state.currentThread,
      messages: state.currentThread?.id === threadId ? [] : state.messages,
    })),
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
  appendStreamChunk: (messageId, chunk, mode = 'append') =>
    set((state) => ({
      streamChunks: {
        ...state.streamChunks,
        [messageId]: mode === 'replace' ? chunk : (state.streamChunks[messageId] || '') + chunk,
      },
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
  setCollaborations: (threadId, collaborations) =>
    set((state) => ({
      collaborations: {
        ...state.collaborations,
        [threadId]: collaborations,
      },
    })),
  upsertCollaboration: (collaboration) =>
    set((state) => {
      const list = state.collaborations[collaboration.threadId] || [];
      const index = list.findIndex((item) => item.id === collaboration.id);
      const next = index === -1 ? [collaboration, ...list] : list.map((item) => (item.id === collaboration.id ? collaboration : item));
      return {
        collaborations: {
          ...state.collaborations,
          [collaboration.threadId]: next,
        },
      };
    }),
}));
