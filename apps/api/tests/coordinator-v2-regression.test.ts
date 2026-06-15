import { describe, expect, it } from 'vitest';
import { ServerToClientEvents } from '@agent-im/shared';
import { app } from '../src/index';
import { prisma } from '../src/prisma';
import { agentRuntimeRegistry } from '../src/services/agent-runtime';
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
  return JSON.parse(res.payload).token as string;
}

describe('Coordinator V2 regression isolation', () => {
  it('keeps legacy collaboration route shapes unchanged while V2 routes live separately', async () => {
    const token = await registerAndLogin(`coord_v2_regression_${Date.now()}`);
    const threadRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${token}` },
      payload: { type: 'GROUP', name: `legacy-shape-${Date.now()}`, memberIds: [] },
    });
    expect(threadRes.statusCode).toBe(201);
    const threadId = JSON.parse(threadRes.payload).thread.id;

    const legacyList = await server.inject({
      method: 'GET',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(legacyList.statusCode).toBe(200);
    expect(JSON.parse(legacyList.payload)).toHaveProperty('collaborations');

    const v2Health = await server.inject({
      method: 'GET',
      url: '/api/coordinator-v2/health',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(v2Health.statusCode).toBe(200);
    expect(JSON.parse(v2Health.payload)).toEqual({ ok: true, service: 'coordinator-v2' });
  });

  it('keeps provider runtime fallback metrics isolated from V2 fallback policy', async () => {
    agentRuntimeRegistry.resetMetrics();
    const token = await registerAndLogin(`coord_v2_provider_isolation_${Date.now()}`);
    const run = await server.inject({
      method: 'POST',
      url: '/api/coordinator-v2/runs',
      headers: { authorization: `Bearer ${token}` },
      payload: { question: 'Provider isolation', providers: ['qwen', 'mock'], allowFallback: true, backend: 'mock', interactive: false },
    });
    expect(run.statusCode).toBe(201);
    expect(JSON.parse(run.payload).run.fallbackAllowed).toBe(true);
    expect(agentRuntimeRegistry.getMetrics().providerFallbackCount).toBe(0);
  });

  it('keeps @mention dispatch and A2A handoff contracts unchanged', async () => {
    const token = await registerAndLogin(`coord_v2_dispatch_isolation_${Date.now()}`);
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: { agentConfig: true },
      orderBy: { createdAt: 'asc' },
    });
    const pmAgent = agents.find((agent) => agent.agentConfig?.role === 'PM');
    const devAgent = agents.find((agent) => agent.agentConfig?.role === 'DEV');
    if (!pmAgent || !devAgent) throw new Error('PM or DEV agent not found in seed');

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${token}` },
      payload: { type: 'GROUP', name: `dispatch-isolation-${Date.now()}`, memberIds: [pmAgent.id, devAgent.id] },
    });
    expect(createRes.statusCode).toBe(201);
    const threadId = JSON.parse(createRes.payload).thread.id;

    const mentionRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${token}` },
      payload: { content: `@${devAgent.username} keep the point-to-point route`, mentions: [devAgent.id] },
    });
    expect(mentionRes.statusCode).toBe(201);
    const mentionBody = JSON.parse(mentionRes.payload);
    expect(mentionBody.message.mentions).toEqual([devAgent.id]);
    expect(mentionBody.invocationIds).toHaveLength(1);

    const invocationRows = await prisma.$queryRaw<Array<{ agentUserId: string; state: string }>>`
      SELECT agentUserId, state
      FROM agent_invocations
      WHERE id = ${mentionBody.invocationIds[0]}
    `;
    expect(invocationRows[0].agentUserId).toBe(devAgent.id);
    expect(['PENDING', 'RUNNING', 'COMPLETED']).toContain(invocationRows[0].state);

    const pmRuntime = new MockAgentService({
      agentId: pmAgent.id,
      agentName: pmAgent.nickname || pmAgent.username,
      role: 'PM',
      a2aStrategy: 'serial',
    });
    const depthZeroMessages: any[] = [];
    for await (const msg of pmRuntime.invoke({
      threadId,
      messages: [],
      mentionedBy: 'coord-v2-regression',
      availableAgents: [pmAgent.id, devAgent.id],
      depth: 0,
    })) {
      depthZeroMessages.push(msg);
    }
    const handoffs = depthZeroMessages.filter((msg) => msg.type === 'a2a_handoff');
    expect(handoffs).toHaveLength(1);
    expect(handoffs[0].targetAgentId).toBe(devAgent.id);

    const depthOneMessages: any[] = [];
    for await (const msg of pmRuntime.invoke({
      threadId,
      messages: [],
      mentionedBy: 'coord-v2-regression',
      availableAgents: [pmAgent.id, devAgent.id],
      depth: 1,
    })) {
      depthOneMessages.push(msg);
    }
    expect(depthOneMessages.filter((msg) => msg.type === 'a2a_handoff')).toHaveLength(0);
  });

  it('keeps WebSocket client contract backward compatible while adding read-only V2 events', () => {
    const handlers: Pick<
      ServerToClientEvents,
      'message:new' | 'collaboration:update' | 'coordinator-v2:update' | 'coordinator-v2:log' | 'coordinator-v2:gate'
    > = {
      'message:new': () => undefined,
      'collaboration:update': () => undefined,
      'coordinator-v2:update': () => undefined,
      'coordinator-v2:log': () => undefined,
      'coordinator-v2:gate': () => undefined,
    };

    expect(Object.keys(handlers)).toEqual(
      expect.arrayContaining(['message:new', 'collaboration:update', 'coordinator-v2:update', 'coordinator-v2:log', 'coordinator-v2:gate'])
    );
  });
});
