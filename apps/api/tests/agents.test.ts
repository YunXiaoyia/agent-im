import { describe, it, expect, beforeAll } from 'vitest';
import { app } from '../src/index';
import { agentRegistry } from '../src/services/agent-registry';
import { MockAgentService } from '../src/services/mock-agent';

const server = app;

async function registerAndLogin(username: string) {
  await server.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: 'testpass', nickname: username },
  });
  const res = await server.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: 'testpass' },
  });
  return JSON.parse(res.payload).token;
}

describe('Agent API', () => {
  let token: string;

  beforeAll(async () => {
    token = await registerAndLogin(`admin_agent_${Date.now()}`);
  });

  it('GET /api/agents - should list agents', async () => {
    const res = await server.inject({
      method: 'GET',
      url: '/api/agents',
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.agents)).toBe(true);
  });

  it('POST /api/agents - should create an agent', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        username: `test_agent_${Date.now()}`,
        nickname: 'Test Agent',
        role: 'DEV',
        provider: 'mock',
        model: 'mock',
      },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.agent.type).toBe('AGENT');
    expect(body.agent.config.role).toBe('DEV');
  });

  it('POST /api/agents - should reject duplicate username', async () => {
    const username = `dup_agent_${Date.now()}`;
    await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${token}` },
      payload: { username, nickname: 'First', role: 'DEV' },
    });

    const res = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${token}` },
      payload: { username, nickname: 'Second', role: 'QA' },
    });
    expect(res.statusCode).toBe(409);
  });

  it('PUT /api/agents/:id - should update agent', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${token}` },
      payload: { username: `upd_agent_${Date.now()}`, nickname: 'Before', role: 'DEV' },
    });
    const { agent } = JSON.parse(createRes.payload);

    const res = await server.inject({
      method: 'PUT',
      url: `/api/agents/${agent.id}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { nickname: 'After', role: 'QA' },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.agent.nickname).toBe('After');
    expect(body.agent.config.role).toBe('QA');
  });

  it('DELETE /api/agents/:id - should delete agent', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${token}` },
      payload: { username: `del_agent_${Date.now()}`, role: 'DEV' },
    });
    const { agent } = JSON.parse(createRes.payload);

    const res = await server.inject({
      method: 'DELETE',
      url: `/api/agents/${agent.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(204);
  });

  it('POST /api/agents/:id/invoke - should invoke agent', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${token}` },
      payload: { username: `inv_agent_${Date.now()}`, role: 'PM' },
    });
    const { agent } = JSON.parse(createRes.payload);

    const res = await server.inject({
      method: 'POST',
      url: `/api/agents/${agent.id}/invoke`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        threadId: 'test-thread',
        messages: [{ id: '1', threadId: 'test-thread', senderId: 'user1', sender: { id: 'user1', username: 'user', nickname: null, type: 'HUMAN', status: 'ONLINE', createdAt: new Date().toISOString() }, type: 'TEXT', content: 'Hello', mentions: [], createdAt: new Date().toISOString() }],
        mentionedBy: 'user1',
        availableAgents: [],
        depth: 0,
      },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.response).toBeDefined();
    expect(body.agentId).toBe(agent.id);
  });
});

describe('AgentRegistry', () => {
  it('should register and retrieve agents', () => {
    const mockAgent = new MockAgentService({ agentId: 'a1', agentName: 'Test', role: 'DEV' });
    agentRegistry.register('a1', mockAgent);

    expect(agentRegistry.has('a1')).toBe(true);
    expect(agentRegistry.get('a1')).toBe(mockAgent);
    expect(agentRegistry.getStatus('a1').state).toBe('idle');

    agentRegistry.unregister('a1');
    expect(agentRegistry.has('a1')).toBe(false);
  });

  it('should return error status for unregistered agent', () => {
    const status = agentRegistry.getStatus('nonexistent');
    expect(status.state).toBe('error');
  });
});

describe('MockAgentService', () => {
  it('should stream text chunks and end with done', async () => {
    const agent = new MockAgentService({ agentId: 'm1', agentName: 'Mock', role: 'DEV' });
    const context = {
      threadId: 't1',
      messages: [{ id: '1', threadId: 't1', senderId: 'u1', sender: { id: 'u1', username: 'user', nickname: null, type: 'HUMAN', status: 'ONLINE', createdAt: new Date().toISOString() }, type: 'TEXT', content: 'Hello', mentions: [], createdAt: new Date().toISOString() }],
      mentionedBy: 'u1',
      availableAgents: [],
      depth: 0,
    };

    const messages: any[] = [];
    for await (const msg of agent.invoke(context)) {
      messages.push(msg);
    }

    expect(messages.length).toBeGreaterThan(0);
    expect(messages[messages.length - 1].type).toBe('done');
    const textMessages = messages.filter((m) => m.type === 'text');
    expect(textMessages.length).toBeGreaterThan(0);
  });

  it('should pick different responses based on keywords', async () => {
    const agent = new MockAgentService({ agentId: 'm2', agentName: 'Mock', role: 'PM' });

    const helpContext = {
      threadId: 't1',
      messages: [{ id: '1', threadId: 't1', senderId: 'u1', sender: { id: 'u1', username: 'user', nickname: null, type: 'HUMAN', status: 'ONLINE', createdAt: new Date().toISOString() }, type: 'TEXT', content: 'help me', mentions: [], createdAt: new Date().toISOString() }],
      mentionedBy: 'u1',
      availableAgents: [],
      depth: 0,
    };

    const chunks: string[] = [];
    for await (const msg of agent.invoke(helpContext)) {
      if (msg.type === 'text') chunks.push(msg.content);
    }
    const response = chunks.join('');
    expect(response.toLowerCase()).toContain('help');
  });
});
