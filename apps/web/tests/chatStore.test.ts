import { describe, it, expect, beforeEach } from 'vitest';
import { useChatStore } from '../src/store/chatStore';

describe('chatStore', () => {
  beforeEach(() => {
    useChatStore.setState({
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
    });
  });

  it('should add message', () => {
    const message = {
      id: '1',
      threadId: 't1',
      senderId: 'u1',
      sender: { id: 'u1', username: 'alice', nickname: null, type: 'HUMAN', status: 'ONLINE', createdAt: '' },
      type: 'TEXT',
      content: 'hello',
      mentions: [],
      createdAt: new Date().toISOString(),
    };
    useChatStore.getState().addMessage(message);
    expect(useChatStore.getState().messages).toHaveLength(1);
    expect(useChatStore.getState().messages[0].content).toBe('hello');
  });

  it('should append stream chunk', () => {
    useChatStore.getState().appendStreamChunk('msg1', 'Hello');
    useChatStore.getState().appendStreamChunk('msg1', ' World');
    expect(useChatStore.getState().streamChunks['msg1']).toBe('Hello World');
  });

  it('should set typing agents', () => {
    useChatStore.getState().setTypingAgents('t1', [{ agentId: 'a1', agentName: 'PM' }]);
    expect(useChatStore.getState().typingAgents['t1']).toHaveLength(1);
    expect(useChatStore.getState().typingAgents['t1'][0].agentName).toBe('PM');
  });

  it('should upsert collaborations by thread', () => {
    const collaboration = {
      id: 'run1',
      threadId: 't1',
      workroomThreadId: null,
      workroomThread: null,
      workspace: null,
      initiatorId: 'u1',
      callbackToId: 'u1',
      question: 'Build dashboard',
      context: null,
      plan: 'plan',
      runBrief: null,
      loopState: null,
      finalReport: null,
      dispatchStrategy: 'parallel',
      triggerType: 'manual',
      state: 'RUNNING',
      errorMessage: null,
      createdAt: new Date().toISOString(),
      startedAt: new Date().toISOString(),
      finishedAt: null,
      participants: [],
      conflicts: [],
    };

    useChatStore.getState().upsertCollaboration(collaboration);
    useChatStore.getState().upsertCollaboration({ ...collaboration, state: 'COMPLETED' });

    expect(useChatStore.getState().collaborations.t1).toHaveLength(1);
    expect(useChatStore.getState().collaborations.t1[0].state).toBe('COMPLETED');
  });

  it('should index collaboration workroom thread under parent thread', () => {
    const collaboration = {
      id: 'run1',
      threadId: 'main-thread',
      workroomThreadId: 'workroom-thread',
      workroomThread: {
        id: 'workroom-thread',
        type: 'WORKROOM',
        name: '工作室 · Build dashboard',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        members: [],
      },
      workspace: null,
      initiatorId: 'u1',
      callbackToId: 'u1',
      question: 'Build dashboard',
      context: null,
      plan: 'plan',
      runBrief: null,
      loopState: null,
      finalReport: null,
      dispatchStrategy: 'parallel',
      triggerType: 'manual',
      state: 'RUNNING',
      errorMessage: null,
      createdAt: new Date().toISOString(),
      startedAt: new Date().toISOString(),
      finishedAt: null,
      participants: [],
      conflicts: [],
    };

    useChatStore.getState().upsertCollaboration(collaboration);

    expect(useChatStore.getState().workroomParents['workroom-thread']).toBe('main-thread');
    expect(useChatStore.getState().threads[0]).toMatchObject({
      id: 'workroom-thread',
      type: 'WORKROOM',
      parentThreadId: 'main-thread',
      collaborationId: 'run1',
    });
  });
});
