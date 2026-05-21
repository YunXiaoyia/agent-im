import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { app } from '../src/index';
import { prisma } from '../src/prisma';
import { skillRegistry, SkillRegistry, registerDefaultMockSkills } from '../src/services/skill-registry';
import { MockAgentService } from '../src/services/mock-agent';
import { getRoleKnowledge, getDefaultSkillsForRole, getSystemPromptForRole } from '../src/services/role-knowledge';
import { AgentRole } from '@agent-im/shared';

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
  const res = await server.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'alice', password: 'password' },
  });
  return JSON.parse(res.payload).token;
}

describe('SkillRegistry', () => {
  it('should register and execute a mock skill', async () => {
    const registry = new SkillRegistry();
    registry.register('test_skill', {
      name: 'test_skill',
      description: 'A test skill',
      handler: (ctx) => ({ success: true, output: `Handled ${ctx.input}` }),
    });

    expect(registry.has('test_skill')).toBe(true);

    const result = await registry.execute('test_skill', {
      agentId: 'a1',
      agentName: 'TestAgent',
      role: 'DEV',
      threadId: 't1',
      input: 'hello',
    });

    expect(result.success).toBe(true);
    expect(result.output).toBe('Handled hello');
  });

  it('should return error for unknown skill', async () => {
    const registry = new SkillRegistry();
    const result = await registry.execute('unknown', {
      agentId: 'a1',
      agentName: 'TestAgent',
      role: 'DEV',
      threadId: 't1',
      input: 'hello',
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('not found');
  });

  it('should list all registered skills', () => {
    const registry = new SkillRegistry();
    registry.register('skill_a', { name: 'skill_a', description: 'A', handler: () => ({ success: true, output: 'A' }) });
    registry.register('skill_b', { name: 'skill_b', description: 'B', handler: () => ({ success: true, output: 'B' }) });

    const list = registry.list();
    expect(list.length).toBe(2);
    expect(list.map((s) => s.name)).toContain('skill_a');
    expect(list.map((s) => s.name)).toContain('skill_b');
  });
});

describe('Default Mock Skills', () => {
  it('should register all default mock skills', () => {
    registerDefaultMockSkills();
    const skills = skillRegistry.list();
    const names = skills.map((s) => s.name);

    expect(names).toContain('task_assign');
    expect(names).toContain('code_gen');
    expect(names).toContain('ui_design');
    expect(names).toContain('bug_report');
  });

  it('should execute a default mock skill successfully', async () => {
    registerDefaultMockSkills();
    const result = await skillRegistry.execute('code_gen', {
      agentId: 'dev-1',
      agentName: 'Dev Agent',
      role: 'DEV',
      threadId: 't1',
      input: 'generate a function',
    });

    expect(result.success).toBe(true);
    expect(result.output).toContain('code_gen');
    expect(result.output).toContain('Dev Agent');
  });
});

describe('MockAgentService with Skills', () => {
  it('should detect tool_use when message contains skill keyword', async () => {
    const agent = new MockAgentService({
      agentId: 'dev-1',
      agentName: 'Dev',
      role: 'DEV',
      skills: [{ id: 's1', name: 'code_gen', description: 'Generate code', handler: 'mock', createdAt: new Date().toISOString() }],
      streamChunks: false,
    });

    const context = {
      threadId: 't1',
      messages: [
        {
          id: '1',
          threadId: 't1',
          senderId: 'u1',
          sender: { id: 'u1', username: 'user', nickname: null, type: 'HUMAN' as any, status: 'ONLINE' as any, createdAt: new Date().toISOString() },
          type: 'TEXT' as any,
          content: 'Please use code_gen to create a function',
          mentions: [],
          createdAt: new Date().toISOString(),
        },
      ],
      mentionedBy: 'u1',
      availableAgents: [],
      depth: 0,
    };

    const messages: any[] = [];
    for await (const msg of agent.invoke(context)) {
      messages.push(msg);
    }

    const toolUse = messages.find((m) => m.type === 'tool_use');
    expect(toolUse).toBeDefined();
    expect(toolUse.toolName).toBe('code_gen');

    const skillResult = messages.find((m) => m.type === 'text' && m.content.includes('[Skill Result]'));
    expect(skillResult).toBeDefined();
    expect(skillResult.content).toContain('code_gen');
  });

  it('should NOT detect tool_use when no matching skill', async () => {
    const agent = new MockAgentService({
      agentId: 'dev-1',
      agentName: 'Dev',
      role: 'DEV',
      skills: [{ id: 's1', name: 'code_gen', description: 'Generate code', handler: 'mock', createdAt: new Date().toISOString() }],
      streamChunks: false,
    });

    const context = {
      threadId: 't1',
      messages: [
        {
          id: '1',
          threadId: 't1',
          senderId: 'u1',
          sender: { id: 'u1', username: 'user', nickname: null, type: 'HUMAN' as any, status: 'ONLINE' as any, createdAt: new Date().toISOString() },
          type: 'TEXT' as any,
          content: 'Just a normal message without any skill keyword',
          mentions: [],
          createdAt: new Date().toISOString(),
        },
      ],
      mentionedBy: 'u1',
      availableAgents: [],
      depth: 0,
    };

    const messages: any[] = [];
    for await (const msg of agent.invoke(context)) {
      messages.push(msg);
    }

    const toolUse = messages.find((m) => m.type === 'tool_use');
    expect(toolUse).toBeUndefined();
  });
});

describe('Role Knowledge', () => {
  const repoRoot = path.resolve(__dirname, '../../..');
  const knowledgeRoot = path.join(repoRoot, 'skills', 'knowledge');
  const toolsReadme = path.join(repoRoot, 'skills', 'tools', 'README.md');

  it('should return knowledge for all roles', () => {
    for (const role of Object.values(AgentRole)) {
      const knowledge = getRoleKnowledge(role);
      expect(knowledge).toBeDefined();
      expect(knowledge!.systemPrompt.length).toBeGreaterThan(0);
      expect(knowledge!.defaultSkills.length).toBeGreaterThan(0);
    }
  });

  it('should persist non-empty knowledge README files for all default roles', () => {
    const roleDirs = ['pm', 'architect', 'dev', 'qa', 'designer'];

    for (const roleDir of roleDirs) {
      const readmePath = path.join(knowledgeRoot, roleDir, 'README.md');
      expect(fs.existsSync(readmePath)).toBe(true);

      const content = fs.readFileSync(readmePath, 'utf8').trim();
      expect(content.length).toBeGreaterThan(0);
    }
  });

  it('should persist a non-empty tools mapping README', () => {
    expect(fs.existsSync(toolsReadme)).toBe(true);

    const content = fs.readFileSync(toolsReadme, 'utf8');
    expect(content).toContain('Mock Skill handlers');
    expect(content).toContain('未来目标工具');
  });

  it('should return correct default skills for PM', () => {
    const skills = getDefaultSkillsForRole('PM');
    expect(skills).toContain('task_assign');
    expect(skills).toContain('progress_track');
    expect(skills).toContain('coordination');
  });

  it('should return correct default skills for ARCHITECT', () => {
    const skills = getDefaultSkillsForRole('ARCHITECT');
    expect(skills).toContain('design_review');
    expect(skills).toContain('api_design');
  });

  it('should return correct default skills for DEV', () => {
    const skills = getDefaultSkillsForRole('DEV');
    expect(skills).toContain('code_gen');
    expect(skills).toContain('debug');
  });

  it('should return correct default skills for QA', () => {
    const skills = getDefaultSkillsForRole('QA');
    expect(skills).toContain('test_case_gen');
    expect(skills).toContain('bug_report');
  });

  it('should return correct default skills for DESIGNER', () => {
    const skills = getDefaultSkillsForRole('DESIGNER');
    expect(skills).toContain('ui_design');
    expect(skills).toContain('visual_review');
  });

  it('should return fallback for unknown role', () => {
    const prompt = getSystemPromptForRole('UNKNOWN');
    expect(prompt).toContain('UNKNOWN');
  });
});

describe('Agent API with Skills', () => {
  let token: string;

  beforeAll(async () => {
    token = await loginAdmin();
  });

  it('GET /api/agents should include skills array', async () => {
    const res = await server.inject({
      method: 'GET',
      url: '/api/agents',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.agents)).toBe(true);

    for (const agent of body.agents) {
      expect(agent).toHaveProperty('skills');
      expect(Array.isArray(agent.skills)).toBe(true);
    }
  });

  it('POST /api/agents should bind skills and return them', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        username: `skill_agent_${Date.now()}`,
        nickname: 'Skill Agent',
        role: 'DEV',
        skills: ['code_gen', 'code_review'],
      },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.agent.skills).toBeDefined();
    expect(body.agent.skills.length).toBe(2);
    const skillNames = body.agent.skills.map((s: any) => s.name);
    expect(skillNames).toContain('code_gen');
    expect(skillNames).toContain('code_review');
  });

  it('PUT /api/agents/:id should update skill bindings', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        username: `upd_skill_agent_${Date.now()}`,
        nickname: 'Before',
        role: 'DEV',
        skills: ['code_gen'],
      },
    });
    const { agent } = JSON.parse(createRes.payload);
    expect(agent.skills.length).toBe(1);

    const updateRes = await server.inject({
      method: 'PUT',
      url: `/api/agents/${agent.id}`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        skills: ['debug', 'refactor'],
      },
    });
    expect(updateRes.statusCode).toBe(200);
    const updated = JSON.parse(updateRes.payload);
    expect(updated.agent.skills.length).toBe(2);
    const skillNames = updated.agent.skills.map((s: any) => s.name);
    expect(skillNames).toContain('debug');
    expect(skillNames).toContain('refactor');
  });
});

describe('Skill Permission Check', () => {
  it('should allow agent to execute its own skills', async () => {
    registerDefaultMockSkills();
    const result = await skillRegistry.execute('ui_design', {
      agentId: 'designer-1',
      agentName: 'Designer',
      role: 'DESIGNER',
      threadId: 't1',
      input: 'create a button',
    });
    expect(result.success).toBe(true);
    expect(result.output).toContain('ui_design');
  });

  it('should allow any skill execution via registry (runtime check)', async () => {
    // The registry itself does not enforce role-based permissions;
    // permission enforcement is done at the agent/dispatcher layer.
    // This test documents that the registry is open but the agent
    // only invokes skills it has been configured with.
    registerDefaultMockSkills();
    const result = await skillRegistry.execute('code_gen', {
      agentId: 'qa-1',
      agentName: 'QA',
      role: 'QA',
      threadId: 't1',
      input: 'generate code',
    });
    // Registry allows execution; role enforcement is agent-level
    expect(result.success).toBe(true);
  });
});

describe('Seed Skill Bindings', () => {
  it('seeded agents should have skills bound in database', async () => {
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: {
        agentConfig: true,
        agentSkills: { include: { skill: true } },
      },
    });

    // Only check the 5 default seeded agents (not dynamically created test agents)
    const defaultAgentUsernames = ['pm', 'architect', 'dev', 'qa', 'designer'];
    for (const agent of agents) {
      if (!agent.agentConfig || !defaultAgentUsernames.includes(agent.username)) continue;
      const role = agent.agentConfig.role;
      const expectedSkills = getDefaultSkillsForRole(role);
      const actualSkillNames = agent.agentSkills.map((as) => as.skill.name);

      for (const expected of expectedSkills) {
        expect(actualSkillNames).toContain(expected);
      }
    }
  });
});
