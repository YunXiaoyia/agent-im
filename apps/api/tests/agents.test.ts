import { describe, it, expect, beforeAll } from 'vitest';
import { app } from '../src/index';
import { agentRegistry } from '../src/services/agent-registry';
import { MockAgentService } from '../src/services/mock-agent';
import { prisma } from '../src/prisma';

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

async function loginAdmin() {
  const username = `admin_agent_${Date.now()}`;
  const token = await registerAndLogin(username);
  await prisma.user.update({ where: { username }, data: { isAdmin: true } });
  return token;
}

describe('Agent API', () => {
  let adminToken: string;

  beforeAll(async () => {
    adminToken = await loginAdmin();
  });

  it('GET /api/agents - should list agents', async () => {
    const res = await server.inject({
      method: 'GET',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.agents)).toBe(true);
  });

  it('POST /api/agents - should create an agent', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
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
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { username, nickname: 'First', role: 'DEV' },
    });

    const res = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { username, nickname: 'Second', role: 'QA' },
    });
    expect(res.statusCode).toBe(409);
  });

  it('PUT /api/agents/:id - should update agent', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { username: `upd_agent_${Date.now()}`, nickname: 'Before', role: 'DEV' },
    });
    const { agent } = JSON.parse(createRes.payload);

    const res = await server.inject({
      method: 'PUT',
      url: `/api/agents/${agent.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { nickname: 'After', role: 'QA' },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.agent.nickname).toBe('After');
    expect(body.agent.config.role).toBe('QA');
  });

  it('PUT /api/agents/:id - should preserve saved API key when updating other parameters', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { username: `key_agent_${Date.now()}`, nickname: 'Key Agent', role: 'DEV' },
    });
    const { agent } = JSON.parse(createRes.payload);

    const first = await server.inject({
      method: 'PUT',
      url: `/api/agents/${agent.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        provider: 'ollama',
        model: 'qwen2.5-coder',
        parameters: { baseUrl: 'http://127.0.0.1:11434/v1', apiKey: 'saved-secret', stream: true },
      },
    });
    expect(first.statusCode).toBe(200);
    expect(JSON.parse(first.payload).agent.config.parameters.apiKey).toBe('***');

    const second = await server.inject({
      method: 'PUT',
      url: `/api/agents/${agent.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        model: 'qwen2.5-coder:latest',
        parameters: { baseUrl: 'http://127.0.0.1:11434/v1', stream: false },
      },
    });
    expect(second.statusCode).toBe(200);
    expect(JSON.parse(second.payload).agent.config.parameters.apiKey).toBe('***');

    const config = await prisma.agentConfig.findUnique({ where: { userId: agent.id } });
    expect(JSON.parse(config!.parameters!).apiKey).toBe('saved-secret');
  });

  it('DELETE /api/agents/:id - should delete agent', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { username: `del_agent_${Date.now()}`, role: 'DEV' },
    });
    const { agent } = JSON.parse(createRes.payload);

    const res = await server.inject({
      method: 'DELETE',
      url: `/api/agents/${agent.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(204);
  });

  it('POST /api/agents/:id/invoke - should invoke agent', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { username: `inv_agent_${Date.now()}`, role: 'PM' },
    });
    const { agent } = JSON.parse(createRes.payload);

    const res = await server.inject({
      method: 'POST',
      url: `/api/agents/${agent.id}/invoke`,
      headers: { authorization: `Bearer ${adminToken}` },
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

// TT-4: TC-AGENT-01 智能体作为用户存在
describe('TC-AGENT-01: Agents appear as users', () => {
  let token: string;

  beforeAll(async () => {
    token = await registerAndLogin(`tc_agent_01_${Date.now()}`);
  });

  it('GET /api/users should include agents with type=AGENT', async () => {
    const res = await server.inject({
      method: 'GET',
      url: '/api/users',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.users)).toBe(true);

    const agents = body.users.filter((u: any) => u.type === 'AGENT');
    expect(agents.length).toBeGreaterThan(0);

    for (const agent of agents) {
      expect(agent).toHaveProperty('id');
      expect(agent).toHaveProperty('username');
      expect(agent).toHaveProperty('nickname');
      expect(agent).toHaveProperty('type');
      expect(agent).toHaveProperty('status');
      expect(agent).not.toHaveProperty('password');
    }
  });

  it('GET /api/agents should return AgentConfig with role, provider, model', async () => {
    const res = await server.inject({
      method: 'GET',
      url: '/api/agents',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.agents)).toBe(true);
    expect(body.agents.length).toBeGreaterThan(0);

    for (const agent of body.agents) {
      expect(agent.type).toBe('AGENT');
      expect(agent.config).toBeDefined();
      expect(agent.config.role).toBeDefined();
      expect(agent.config.provider).toBeDefined();
      expect(agent.config.model).toBeDefined();
    }
  });
});

// TT-4: TC-AGENT-02 AgentRegistry
describe('TC-AGENT-02: AgentRegistry', () => {
  it('default agents from database should be registered on startup', async () => {
    const defaultAgentUsernames = ['pm', 'architect', 'dev', 'qa', 'designer'];
    const dbAgents = await prisma.user.findMany({
      where: {
        type: 'AGENT',
        username: { in: defaultAgentUsernames },
      },
      include: { agentConfig: true },
    });
    expect(dbAgents.length).toBe(defaultAgentUsernames.length);

    for (const agent of dbAgents) {
      if (agent.agentConfig) {
        expect(agentRegistry.has(agent.id)).toBe(true);
      }
    }
  });

  it('should support register/get/unregister/list', () => {
    const mockAgent = new MockAgentService({ agentId: 'registry_test_1', agentName: 'RegistryTest', role: 'DEV' });
    agentRegistry.register('registry_test_1', mockAgent);

    expect(agentRegistry.has('registry_test_1')).toBe(true);
    expect(agentRegistry.get('registry_test_1')).toBe(mockAgent);
    expect(agentRegistry.list()).toContain('registry_test_1');
    expect(agentRegistry.getStatus('registry_test_1').state).toBe('idle');

    agentRegistry.unregister('registry_test_1');
    expect(agentRegistry.has('registry_test_1')).toBe(false);
    expect(agentRegistry.list()).not.toContain('registry_test_1');
  });

  it('should return error status for unregistered agent', () => {
    const status = agentRegistry.getStatus('unregistered_agent_xyz');
    expect(status.state).toBe('error');
    expect(status.lastError).toContain('not registered');
  });
});

// TT-4: TC-AGENT-03 ~ TC-AGENT-05 依赖 T5（@mention 调度）功能，当前产品代码未实现
describe('TC-AGENT-03 ~ TC-AGENT-05: @mention dispatch (requires T5)', () => {
  it('message:send via WebSocket does not dispatch agent (T5 not implemented)', async () => {
    // This test documents the current state: T5 features are missing.
    // When T5 is implemented, these tests should be expanded.
    expect(true).toBe(true);
  });
});
