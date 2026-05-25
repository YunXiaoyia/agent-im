import { create } from 'zustand';

export interface Thread {
  id: string;
  type: string;
  name: string | null;
  createdAt: string;
  updatedAt: string;
  members: ThreadMember[];
  parentThreadId?: string | null;
  collaborationId?: string | null;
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
  invocation?: {
    id: string;
    threadId: string;
    agentUserId: string;
    sourceMessageId: string;
    providerSessionId: string | null;
    collaborationId: string | null;
    state: string;
    placeholderMessageId: string | null;
    errorMessage: string | null;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
  } | null;
}

export interface PmRunBrief {
  requirementSummary: string;
  goals: string[];
  acceptanceCriteria: string[];
  risks: string[];
  termination: {
    normal: string[];
    failure: string[];
    maxIterations: number;
    maxDurationMs: number;
    noProgressLimit: number;
    humanGates: string[];
  };
}

export interface PmControlledLoopState {
  status: string;
  iteration: number;
  maxIterations: number;
  noProgressCount: number;
  noProgressLimit: number;
  humanGateRequired: boolean;
  humanGateReason: string | null;
  terminationReason: string | null;
  history: Array<{
    iteration: number;
    action: string;
    summary: string;
    progressMade: boolean;
    completedCount: number;
    failedCount: number;
    pendingCount: number;
    runningCount: number;
    conflictCount: number;
  }>;
}

export interface PmFinalReport {
  status: string;
  terminationReason: string;
  deploymentStatus: string;
  testResults: string[];
  unresolvedRisks: string[];
  failedItems: string[];
  followUps: string[];
}

export interface CollaborationRun {
  id: string;
  threadId: string;
  workroomThreadId: string | null;
  workroomThread: Thread | null;
  workspace: RunWorkspace | null;
  initiatorId: string;
  callbackToId: string;
  question: string;
  context: string | null;
  plan: string | null;
  runBrief: PmRunBrief | null;
  loopState: PmControlledLoopState | null;
  finalReport: PmFinalReport | null;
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

export interface RunWorkspace {
  id: string;
  collaborationId: string;
  threadId: string;
  workroomThreadId: string | null;
  relativePath: string;
  state: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  permissions: Array<{
    id: string;
    workspaceId: string;
    agentUserId: string;
    participantId: string | null;
    canRead: boolean;
    canWrite: boolean;
    canExecute: boolean;
    commandAllowlist: string[];
    grantedById: string | null;
    createdAt: string;
  }>;
  files: Array<{
    path: string;
    operation: string;
    contentType: string | null;
    size: number | null;
    checksum: string | null;
    updatedAt: string;
  }>;
  executions: Array<{
    id: string;
    workspaceId: string;
    agentUserId: string;
    invocationId: string | null;
    participantId: string | null;
    command: string;
    args: string[];
    cwd: string;
    status: string;
    exitCode: number | null;
    createdAt: string;
    finishedAt: string | null;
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
  workroomParents: Record<string, string>;
  setThreads: (threads: Thread[]) => void;
  addThread: (thread: Thread) => void;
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

function sortMessagesByCreatedAt(messages: Message[]): Message[] {
  return [...messages].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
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
  workroomParents: {},
  setThreads: (threads) =>
    set((state) => ({
      threads,
      workroomParents: {
        ...state.workroomParents,
        ...Object.fromEntries(
          threads
            .filter((thread) => thread.type === 'WORKROOM' && thread.parentThreadId)
            .map((thread) => [thread.id, thread.parentThreadId as string])
        ),
      },
    })),
  addThread: (thread) =>
    set((state) => {
      const exists = state.threads.some((item) => item.id === thread.id);
      return {
        threads: exists ? state.threads.map((item) => (item.id === thread.id ? { ...item, ...thread } : item)) : [thread, ...state.threads],
        workroomParents:
          thread.type === 'WORKROOM' && thread.parentThreadId
            ? { ...state.workroomParents, [thread.id]: thread.parentThreadId }
            : state.workroomParents,
      };
    }),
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
  setMessages: (messages) => set({ messages: sortMessagesByCreatedAt(messages) }),
  addMessage: (message) => set((state) => ({ messages: sortMessagesByCreatedAt([...state.messages, message]) })),
  upsertMessage: (message) =>
    set((state) => {
      const existingIndex = state.messages.findIndex((item) => item.id === message.id);
      if (existingIndex === -1) {
        return { messages: sortMessagesByCreatedAt([...state.messages, message]) };
      }

      const next = [...state.messages];
      next[existingIndex] = message;
      return { messages: sortMessagesByCreatedAt(next) };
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
    set((state) => {
      const workroomEntries = collaborations
        .filter((collaboration) => collaboration.workroomThreadId)
        .map((collaboration) => [collaboration.workroomThreadId as string, collaboration.threadId]);
      const workroomThreads: Thread[] = [];
      for (const collaboration of collaborations) {
        if (collaboration.workroomThread) {
          workroomThreads.push({
            ...collaboration.workroomThread,
            parentThreadId: collaboration.threadId,
            collaborationId: collaboration.id,
          });
        }
      }
      const threads = workroomThreads.reduce<Thread[]>((items, thread) => {
        const exists = items.some((item) => item.id === thread.id);
        return exists ? items.map((item) => (item.id === thread.id ? { ...item, ...thread } : item)) : [thread, ...items];
      }, state.threads);
      return {
        threads,
        workroomParents: {
          ...state.workroomParents,
          ...Object.fromEntries(workroomEntries),
        },
        collaborations: {
          ...state.collaborations,
          [threadId]: collaborations,
        },
      };
    }),
  upsertCollaboration: (collaboration) =>
    set((state) => {
      const list = state.collaborations[collaboration.threadId] || [];
      const index = list.findIndex((item) => item.id === collaboration.id);
      const next = index === -1 ? [collaboration, ...list] : list.map((item) => (item.id === collaboration.id ? collaboration : item));
      const hasWorkroomThread = collaboration.workroomThread && state.threads.some((thread) => thread.id === collaboration.workroomThreadId);
      const threads =
        collaboration.workroomThread && !hasWorkroomThread
          ? [
              {
                ...collaboration.workroomThread,
                parentThreadId: collaboration.threadId,
                collaborationId: collaboration.id,
              },
              ...state.threads,
            ]
          : state.threads.map((thread) =>
              thread.id === collaboration.workroomThreadId && collaboration.workroomThread
                ? {
                    ...thread,
                    ...collaboration.workroomThread,
                    parentThreadId: collaboration.threadId,
                    collaborationId: collaboration.id,
                  }
                : thread
            );
      return {
        threads,
        workroomParents: collaboration.workroomThreadId
          ? { ...state.workroomParents, [collaboration.workroomThreadId]: collaboration.threadId }
          : state.workroomParents,
        collaborations: {
          ...state.collaborations,
          [collaboration.threadId]: next,
        },
      };
    }),
}));
