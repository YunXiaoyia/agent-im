import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  AgentMessage,
  AgentRuntimeCapabilities,
  AgentRuntimeHealth,
  AgentRuntimeMetadata,
  AgentService,
  AgentStatus,
  ChatContext,
} from '@agent-im/shared';
import { app } from '../src/index';
import { prisma } from '../src/prisma';
import { agentRegistry } from '../src/services/agent-registry';
import { agentRuntimeRegistry, type AgentProviderAdapter, type AgentRuntimeAdapterConfig } from '../src/services/agent-runtime';

const server = app;

async function loginAdmin() {
  const res = await server.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'alice', password: 'password' },
  });
  return JSON.parse(res.payload).token as string;
}

async function loginUser(username: string, password: string) {
  const res = await server.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password },
  });
  return JSON.parse(res.payload).token as string;
}

function waitForMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForCondition(predicate: () => Promise<boolean> | boolean, timeoutMs = 5000, intervalMs = 50) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await predicate()) {
      return;
    }
    await waitForMs(intervalMs);
  }
  throw new Error(`Condition not met within ${timeoutMs}ms`);
}

class ProbeAgentService implements AgentService {
  private status: AgentStatus = { state: 'idle' };

  constructor(private readonly output: string) {}

  async *invoke(context: ChatContext): AsyncIterable<AgentMessage> {
    this.status = { state: 'busy' };
    try {
      expect(context.invocationId).toBeDefined();
      expect(context.sourceMessageId).toBeDefined();
      expect(context.providerSessionId).toMatch(/^ps_[a-f0-9]{24}$/);
      if (context.abortSignal?.aborted) {
        return;
      }
      yield { type: 'text', content: this.output };
      yield { type: 'done' };
    } finally {
      this.status = { state: 'idle' };
    }
  }

  getStatus(): AgentStatus {
    return this.status;
  }
}

class ProbeProviderAdapter implements AgentProviderAdapter {
  id = 'probe-remote';
  provider = 'probe';
  runtime: AgentRuntimeMetadata['runtime'] = 'remote';
  capabilities: AgentRuntimeCapabilities = {
    invocation: true,
    stream: true,
    session: true,
    tools: false,
    cancel: true,
    fallback: false,
    safety: true,
    collaboration: true,
    models: ['probe-model'],
    protocol: 'probe',
  };

  create(config: AgentRuntimeAdapterConfig) {
    return {
      service: new ProbeAgentService(`probe:${config.model}`),
      metadata: {
        provider: config.provider,
        model: config.model,
        adapterId: this.id,
        runtime: this.runtime,
        fallbackUsed: false,
        capabilities: this.capabilities,
      },
    };
  }

  health(config: Pick<AgentRuntimeAdapterConfig, 'provider' | 'model'>): AgentRuntimeHealth {
    return {
      provider: config.provider,
      model: config.model,
      adapterId: this.id,
      available: true,
      status: { state: 'idle' },
      fallbackUsed: false,
      capabilities: this.capabilities,
    };
  }
}

describe('TT-12 Provider runtime selection, fallback, and health', () => {
  let adminToken: string;

  beforeAll(async () => {
    adminToken = await loginAdmin();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    agentRuntimeRegistry.unregisterAdapter('probe');
    agentRuntimeRegistry.resetMetrics();
    delete process.env.AGENT_PROVIDER_ALLOW_MOCK_FALLBACK;
    delete process.env.KIMI_API_KEY;
    const rows = await prisma.user.findMany({
      where: {
        type: 'AGENT',
        username: { startsWith: 'provider_' },
      },
      select: { id: true },
    });
    const ids = rows.map((row) => row.id);
    ids.forEach((agentId) => agentRegistry.unregister(agentId));
    if (ids.length > 0) {
      await prisma.agentSkill.deleteMany({ where: { agentId: { in: ids } } });
      await prisma.agentConfig.deleteMany({ where: { userId: { in: ids } } });
      await prisma.threadMember.deleteMany({ where: { userId: { in: ids } } });
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
    }
  });

  it('TC-PROVIDER-01 selects mock runtime for AgentConfig.provider=mock', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: `provider_mock_${Date.now()}`,
        role: 'DEV',
        provider: 'mock',
        model: 'mock',
      },
    });
    expect(res.statusCode).toBe(201);
    const { agent } = JSON.parse(res.payload);

    const runtime = agentRegistry.getRuntime(agent.id);
    expect(runtime?.provider).toBe('mock');
    expect(runtime?.runtime).toBe('mock');
    expect(runtime?.fallbackUsed).toBe(false);
  });

  it('TC-PROVIDER-01 selects a registered non-mock adapter and invokes through AgentInvocation dispatch', async () => {
    agentRuntimeRegistry.registerAdapter(new ProbeProviderAdapter());

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: `provider_probe_${Date.now()}`,
        role: 'DEV',
        provider: 'probe',
        model: 'probe-model',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const { agent } = JSON.parse(createRes.payload);

    const statusRes = await server.inject({
      method: 'GET',
      url: `/api/agents/${agent.id}/status`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(statusRes.statusCode).toBe(200);
    const statusBody = JSON.parse(statusRes.payload);
    expect(statusBody.runtime.adapterId).toBe('probe-remote');
    expect(statusBody.runtime.provider).toBe('probe');
    expect(statusBody.runtime.available).toBe(true);

    const manualInvokeRes = await server.inject({
      method: 'POST',
      url: `/api/agents/${agent.id}/invoke`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { threadId: 'manual-thread', messages: [], mentionedBy: 'alice', availableAgents: [], depth: 0 },
    });
    expect(manualInvokeRes.statusCode).toBe(400);

    const threadRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { type: 'GROUP', name: `provider-runtime-${Date.now()}`, memberIds: [agent.id] },
    });
    expect(threadRes.statusCode).toBe(201);
    const threadId = JSON.parse(threadRes.payload).thread.id as string;

    const sendRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        content: `hello @${agent.username}`,
        mentions: [agent.id],
        clientRequestId: `provider-${Date.now()}`,
      },
    });
    expect(sendRes.statusCode).toBe(201);
    const { invocationIds } = JSON.parse(sendRes.payload);
    expect(invocationIds).toHaveLength(1);

    await waitForCondition(async () => {
      const rows = await prisma.$queryRaw<Array<{ state: string }>>`
        SELECT state FROM agent_invocations WHERE id = ${invocationIds[0]}
      `;
      return rows[0]?.state === 'COMPLETED';
    });

    const agentMessage = await prisma.message.findFirst({
      where: { threadId, senderId: agent.id, content: { contains: 'probe:probe-model' } },
    });
    expect(agentMessage).not.toBeNull();
  });

  it('invokes an OpenAI-compatible provider through thread dispatch', async () => {
    let requestBody: any = null;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      requestBody = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: `real-provider:${requestBody.model}` } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: `provider_openai_${Date.now()}`,
        role: 'DEV',
        provider: 'openai-compatible',
        model: 'unit-model',
        parameters: {
          baseUrl: 'http://provider.test/v1',
          apiKey: 'unit-key',
          stream: false,
        },
      },
    });
    expect(createRes.statusCode).toBe(201);
    const { agent } = JSON.parse(createRes.payload);

    const threadRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { type: 'GROUP', name: `openai-compatible-${Date.now()}`, memberIds: [agent.id] },
    });
    expect(threadRes.statusCode).toBe(201);
    const threadId = JSON.parse(threadRes.payload).thread.id as string;

    const sendRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        content: `please work @${agent.username}`,
        mentions: [agent.id],
        clientRequestId: `openai-compatible-${Date.now()}`,
      },
    });
    expect(sendRes.statusCode).toBe(201);
    const { invocationIds } = JSON.parse(sendRes.payload);

    await waitForCondition(async () => {
      const rows = await prisma.$queryRaw<Array<{ state: string }>>`
        SELECT state FROM agent_invocations WHERE id = ${invocationIds[0]}
      `;
      return rows[0]?.state === 'COMPLETED';
    });

    const agentMessage = await prisma.message.findFirst({
      where: { threadId, senderId: agent.id, content: { contains: 'real-provider:unit-model' } },
    });
    expect(agentMessage).not.toBeNull();
    const invocationRows = await prisma.$queryRaw<Array<{ providerSessionId: string | null; sourceMessageId: string }>>`
      SELECT providerSessionId, sourceMessageId FROM agent_invocations WHERE id = ${invocationIds[0]}
    `;
    expect(invocationRows[0]?.providerSessionId).toMatch(/^ps_[a-f0-9]{24}$/);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://provider.test/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ authorization: 'Bearer unit-key' }),
      })
    );
    expect(requestBody.model).toBe('unit-model');
    expect(requestBody.stream).toBe(false);
    expect(requestBody.metadata).toEqual(
      expect.objectContaining({
        thread_id: threadId,
        invocation_id: invocationIds[0],
        source_message_id: invocationRows[0].sourceMessageId,
        provider_session_id: invocationRows[0].providerSessionId,
      })
    );
  });

  it('invokes an Anthropic-compatible provider through the same thread dispatch with a distinct protocol contract', async () => {
    let requestedUrl = '';
    let requestBody: any = null;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      requestedUrl = String(input);
      requestBody = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          content: [{ type: 'text', text: `anthropic-provider:${requestBody.model}` }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: `provider_anthropic_${Date.now()}`,
        role: 'DEV',
        provider: 'anthropic-compatible',
        model: 'claude-unit-model',
        parameters: {
          baseUrl: 'http://anthropic.test/v1',
          apiKey: 'anthropic-unit-key',
          stream: false,
          version: '2023-06-01',
        },
      },
    });
    expect(createRes.statusCode).toBe(201);
    const { agent } = JSON.parse(createRes.payload);

    const runtime = agentRegistry.getRuntime(agent.id);
    expect(runtime?.adapterId).toBe('anthropic-compatible-anthropic-compatible');
    expect(runtime?.capabilities.protocol).toBe('anthropic-messages');

    const threadRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { type: 'GROUP', name: `anthropic-compatible-${Date.now()}`, memberIds: [agent.id] },
    });
    expect(threadRes.statusCode).toBe(201);
    const threadId = JSON.parse(threadRes.payload).thread.id as string;

    const sendRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        content: `please work @${agent.username}`,
        mentions: [agent.id],
        clientRequestId: `anthropic-compatible-${Date.now()}`,
      },
    });
    expect(sendRes.statusCode).toBe(201);
    const { invocationIds } = JSON.parse(sendRes.payload);

    await waitForCondition(async () => {
      const rows = await prisma.$queryRaw<Array<{ state: string }>>`
        SELECT state FROM agent_invocations WHERE id = ${invocationIds[0]}
      `;
      return rows[0]?.state === 'COMPLETED';
    });

    const invocationRows = await prisma.$queryRaw<Array<{ providerSessionId: string | null; sourceMessageId: string }>>`
      SELECT providerSessionId, sourceMessageId FROM agent_invocations WHERE id = ${invocationIds[0]}
    `;
    const agentMessage = await prisma.message.findFirst({
      where: { threadId, senderId: agent.id, content: { contains: 'anthropic-provider:claude-unit-model' } },
    });
    expect(agentMessage).not.toBeNull();
    expect(invocationRows[0]?.providerSessionId).toMatch(/^ps_[a-f0-9]{24}$/);
    expect(requestedUrl).toBe('http://anthropic.test/v1/messages');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://anthropic.test/v1/messages',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'x-api-key': 'anthropic-unit-key',
          'anthropic-version': '2023-06-01',
        }),
      })
    );
    expect(requestBody.model).toBe('claude-unit-model');
    expect(requestBody.stream).toBe(false);
    expect(requestBody.max_tokens).toBe(2048);
    expect(requestBody.messages[0].role).toBe('user');
    expect(requestBody.metadata).toEqual(
      expect.objectContaining({
        thread_id: threadId,
        invocation_id: invocationIds[0],
        source_message_id: invocationRows[0].sourceMessageId,
        provider_session_id: invocationRows[0].providerSessionId,
      })
    );
  });

  it('uses an explicitly saved API key before provider environment variables', async () => {
    let requestedUrl = '';
    let requestBody: any = null;
    process.env.KIMI_API_KEY = 'env-kimi-key';

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      requestedUrl = String(input);
      requestBody = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: `kimi-provider:${requestBody.model}` } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: `provider_kimi_${Date.now()}`,
        role: 'PM',
        provider: 'kimi',
        model: 'kimi-for-coding',
        parameters: {
          apiKey: 'saved-kimi-key',
          stream: false,
        },
      },
    });
    expect(createRes.statusCode).toBe(201);
    const { agent } = JSON.parse(createRes.payload);

    const threadRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { type: 'GROUP', name: `kimi-${Date.now()}`, memberIds: [agent.id] },
    });
    expect(threadRes.statusCode).toBe(201);
    const threadId = JSON.parse(threadRes.payload).thread.id as string;

    const sendRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        content: `please work @${agent.username}`,
        mentions: [agent.id],
        clientRequestId: `kimi-${Date.now()}`,
      },
    });
    expect(sendRes.statusCode).toBe(201);
    const { invocationIds } = JSON.parse(sendRes.payload);

    await waitForCondition(async () => {
      const rows = await prisma.$queryRaw<Array<{ state: string }>>`
        SELECT state FROM agent_invocations WHERE id = ${invocationIds[0]}
      `;
      return rows[0]?.state === 'COMPLETED';
    });

    expect(requestedUrl).toBe('https://api.kimi.com/coding/v1/chat/completions');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.kimi.com/coding/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ authorization: 'Bearer saved-kimi-key' }),
      })
    );
    expect(requestBody.model).toBe('kimi-for-coding');
  });

  it('rejects API keys that cannot be sent as authorization headers', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: `provider_bad_key_${Date.now()}`,
        role: 'PM',
        provider: 'kimi',
        model: 'kimi-for-coding',
        parameters: {
          apiKey: '我的 Kimi API Key',
          stream: false,
        },
      },
    });

    expect(createRes.statusCode).toBe(400);
    expect(JSON.parse(createRes.payload).reason).toContain('API key contains invalid characters');
  });

  it('rejects provider models that look like URLs', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: `provider_bad_model_${Date.now()}`,
        role: 'PM',
        provider: 'deepseek',
        model: 'https://api.deepseek.com',
        parameters: {
          apiKey: 'unit-key',
          stream: false,
        },
      },
    });

    expect(createRes.statusCode).toBe(400);
    expect(JSON.parse(createRes.payload).reason).toContain('model must be a model name');
  });

  it('rejects API keys that match the configured model name', async () => {
    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: `provider_model_key_${Date.now()}`,
        role: 'PM',
        provider: 'deepseek',
        model: 'deepseek-v4-flash',
        parameters: {
          apiKey: 'deepseek-v4-flash',
          stream: false,
        },
      },
    });

    expect(createRes.statusCode).toBe(400);
    expect(JSON.parse(createRes.payload).reason).toContain('API key must be a secret key');
  });

  it('supports providers with a full chat completions URL', async () => {
    let requestedUrl = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      requestedUrl = String(input);
      const requestBody = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: `full-url:${requestBody.model}` } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });

    const createRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: `provider_ernie_${Date.now()}`,
        role: 'DEV',
        provider: 'ernie',
        model: 'ernie-test',
        parameters: {
          apiKey: 'unit-key',
          stream: false,
        },
      },
    });
    expect(createRes.statusCode).toBe(201);
    const { agent } = JSON.parse(createRes.payload);

    const threadRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { type: 'GROUP', name: `ernie-${Date.now()}`, memberIds: [agent.id] },
    });
    const threadId = JSON.parse(threadRes.payload).thread.id as string;

    const sendRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        content: `please work @${agent.username}`,
        mentions: [agent.id],
        clientRequestId: `ernie-${Date.now()}`,
      },
    });
    const { invocationIds } = JSON.parse(sendRes.payload);

    await waitForCondition(async () => {
      const rows = await prisma.$queryRaw<Array<{ state: string }>>`
        SELECT state FROM agent_invocations WHERE id = ${invocationIds[0]}
      `;
      return rows[0]?.state === 'COMPLETED';
    });

    expect(requestedUrl).toBe('https://aip.baidubce.com/rpc/2.0/ai_custom/v1/wenxinworkshop/chat/completions');
  });

  it('TC-PROVIDER-02 falls back to mock only when explicitly allowed and exposes fallback telemetry', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: `provider_fallback_${Date.now()}`,
        role: 'QA',
        provider: 'unregistered-provider',
        model: 'missing-model',
        parameters: { allowMockFallback: true },
      },
    });
    expect(res.statusCode).toBe(201);
    const { agent } = JSON.parse(res.payload);

    const runtime = agentRegistry.getRuntime(agent.id);
    expect(runtime?.provider).toBe('unregistered-provider');
    expect(runtime?.model).toBe('missing-model');
    expect(runtime?.runtime).toBe('mock');
    expect(runtime?.fallbackUsed).toBe(true);
    expect(runtime?.fallbackReason).toContain('not registered');

    const contractRes = await server.inject({
      method: 'GET',
      url: '/api/agents/runtime/contract',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(contractRes.statusCode).toBe(200);
    const body = JSON.parse(contractRes.payload);
    expect(body.metrics.providerFallbackCount).toBeGreaterThanOrEqual(1);
    expect(body.fallbackEvents.some((event: any) => event.provider === 'unregistered-provider')).toBe(true);
  });

  it('TC-PROVIDER-02 returns a stable error when fallback is not allowed', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: `provider_no_fallback_${Date.now()}`,
        role: 'QA',
        provider: 'unregistered-provider',
        model: 'missing-model',
      },
    });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.payload);
    expect(body.error).toBe('Agent runtime unavailable');
    expect(body.reason).toContain('not registered');
  });

  it('TC-PROVIDER-03 and TC-PROVIDER-06 expose health and structured external provider contract', async () => {
    agentRuntimeRegistry.registerAdapter(new ProbeProviderAdapter());

    const runtimeContractRes = await server.inject({
      method: 'GET',
      url: '/api/agents/runtime/contract',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(runtimeContractRes.statusCode).toBe(200);
    const runtimeContractBody = JSON.parse(runtimeContractRes.payload);
    const openaiAdapter = runtimeContractBody.adapters.find((adapter: any) => adapter.provider === 'openai-compatible');
    const anthropicAdapter = runtimeContractBody.adapters.find((adapter: any) => adapter.provider === 'anthropic-compatible');
    expect(openaiAdapter?.capabilities.protocol).toBe('openai-chat-completions');
    expect(anthropicAdapter?.capabilities.protocol).toBe('anthropic-messages');
    expect(openaiAdapter?.id).not.toBe(anthropicAdapter?.id);

    const anthropicHealthRes = await server.inject({
      method: 'GET',
      url: '/api/agents/runtime/health?provider=anthropic-compatible&model=claude-unit-model',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(anthropicHealthRes.statusCode).toBe(200);
    const anthropicHealth = JSON.parse(anthropicHealthRes.payload).health;
    expect(anthropicHealth.adapterId).toBe('anthropic-compatible-anthropic-compatible');
    expect(anthropicHealth.available).toBe(false);
    expect(anthropicHealth.capabilities.protocol).toBe('anthropic-messages');

    const healthRes = await server.inject({
      method: 'GET',
      url: '/api/agents/runtime/health?provider=probe&model=probe-model',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(healthRes.statusCode).toBe(200);
    const healthBody = JSON.parse(healthRes.payload);
    expect(healthBody.health.available).toBe(true);
    expect(healthBody.health.capabilities.models).toContain('probe-model');

    const missingHealthRes = await server.inject({
      method: 'GET',
      url: '/api/agents/runtime/health?provider=not-real&model=x',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(missingHealthRes.statusCode).toBe(200);
    const missingHealth = JSON.parse(missingHealthRes.payload).health;
    expect(missingHealth.available).toBe(false);
    expect(missingHealth.unavailableReason).toContain('not registered');

    const contract = runtimeContractBody.contract;
    expect(contract.invocation.entrypoint).toBe('AgentService.invoke');
    expect(contract.invocation.requiresAgentInvocation).toBe(true);
    expect(contract.stream.events).toEqual(expect.arrayContaining(['text', 'tool_use', 'tool_result', 'error', 'done']));
    expect(contract.session.requiredTraceFields).toEqual(
      expect.arrayContaining(['threadId', 'invocationId', 'sourceMessageId', 'providerSessionId'])
    );
    expect(contract.safety.requiresAllowlist).toBe(true);
    expect(contract.safety.forbidsSecretLogging).toBe(true);
    expect(contract.collaboration.forbidProviderFanout).toBe(true);
    expect(contract.cliAndRemoteRegistration.registry).toBe('AgentRuntimeRegistry');
  });

  it('allows an authenticated non-admin user to update existing agent provider config', async () => {
    const bobToken = await loginUser('bob', 'password');
    const agent = await prisma.user.findFirst({
      where: { username: 'dev', type: 'AGENT' },
      include: { agentConfig: true },
    });
    expect(agent?.agentConfig).toBeTruthy();

    const res = await server.inject({
      method: 'PUT',
      url: `/api/agents/${agent!.id}`,
      headers: { authorization: `Bearer ${bobToken}` },
      payload: {
        provider: 'ollama',
        model: 'qwen2.5-coder',
        parameters: { baseUrl: 'http://127.0.0.1:11434/v1', stream: false },
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.agent.config.provider).toBe('ollama');
    expect(body.agent.config.model).toBe('qwen2.5-coder');

    await server.inject({
      method: 'PUT',
      url: `/api/agents/${agent!.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        provider: agent!.agentConfig!.provider,
        model: agent!.agentConfig!.model,
        parameters: agent!.agentConfig!.parameters ? JSON.parse(agent!.agentConfig!.parameters) : null,
      },
    });
  });
});
