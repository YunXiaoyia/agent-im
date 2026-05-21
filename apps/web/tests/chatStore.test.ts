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
});
