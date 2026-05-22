import {
  AgentRuntimeCapabilities,
  AgentRuntimeHealth,
  AgentRuntimeMetadata,
  ExternalAgentProviderContract,
  AgentService,
  ChatContext,
  AgentMessage,
  AgentStatus,
  SkillDTO,
} from '@agent-im/shared';
import { MockAgentService } from './mock-agent';
import { AnthropicCompatibleProviderAdapter } from './anthropic-compatible-agent';
import { OpenAICompatibleProviderAdapter } from './openai-compatible-agent';

export type AgentRuntimeKind = AgentRuntimeMetadata['runtime'];

export interface AgentRuntimeAdapterConfig {
  agentId: string;
  agentName: string;
  role: string;
  provider: string;
  model: string;
  systemPrompt?: string | null;
  parameters?: Record<string, unknown> | null;
  skills?: SkillDTO[];
}

export interface AgentRuntimeRegistration {
  service: AgentService;
  metadata: AgentRuntimeMetadata;
}

export interface AgentProviderAdapter {
  id: string;
  provider: string;
  runtime: AgentRuntimeKind;
  capabilities: AgentRuntimeCapabilities;
  create(config: AgentRuntimeAdapterConfig): AgentRuntimeRegistration;
  health(config: Pick<AgentRuntimeAdapterConfig, 'provider' | 'model'>): AgentRuntimeHealth;
}

const DEFAULT_EXTERNAL_CAPABILITIES: AgentRuntimeCapabilities = {
  invocation: true,
  stream: true,
  session: true,
  tools: true,
  cancel: true,
  fallback: false,
  safety: true,
  collaboration: true,
  models: [],
  protocol: 'external',
};

export function getMockRuntimeCapabilities(models: string[] = ['mock']): AgentRuntimeCapabilities {
  return {
    invocation: true,
    stream: true,
    session: true,
    tools: true,
    cancel: true,
    fallback: true,
    safety: true,
    collaboration: false,
    models,
    protocol: 'mock',
  };
}

function shouldFallbackToMock(parameters?: Record<string, unknown> | null) {
  return parameters?.allowMockFallback === true || process.env.AGENT_PROVIDER_ALLOW_MOCK_FALLBACK === 'true';
}

function parseBoolean(value: unknown): boolean {
  return value === true || value === 'true';
}

function sanitizeReason(reason: string) {
  return reason.replace(/[A-Za-z0-9_+.-]+@[A-Za-z0-9.-]+/g, '[redacted-email]');
}

class MockProviderAdapter implements AgentProviderAdapter {
  id = 'mock';
  provider = 'mock';
  runtime: AgentRuntimeKind = 'mock';
  capabilities = getMockRuntimeCapabilities(['mock']);

  create(config: AgentRuntimeAdapterConfig): AgentRuntimeRegistration {
    const service = new MockAgentService({
      agentId: config.agentId,
      agentName: config.agentName,
      role: config.role,
      a2aStrategy: config.parameters?.a2aStrategy === 'parallel' ? 'parallel' : 'serial',
      skills: config.skills,
    });

    return {
      service,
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

class UnavailableExternalAdapter implements AgentProviderAdapter {
  id: string;
  provider: string;
  runtime: AgentRuntimeKind;
  capabilities: AgentRuntimeCapabilities;

  constructor(provider: string, runtime: AgentRuntimeKind = 'remote', models: string[] = []) {
    this.id = `${provider}-${runtime}`;
    this.provider = provider;
    this.runtime = runtime;
    this.capabilities = { ...DEFAULT_EXTERNAL_CAPABILITIES, models };
  }

  create(config: AgentRuntimeAdapterConfig): AgentRuntimeRegistration {
    if (!parseBoolean(config.parameters?.enabled)) {
      throw new Error(`Provider ${config.provider} is not configured`);
    }

    return {
      service: new ContractOnlyAgentService(config.provider, config.model),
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
    const enabled = process.env[`AGENT_PROVIDER_${config.provider.toUpperCase()}_ENABLED`] === 'true';
    return {
      provider: config.provider,
      model: config.model,
      adapterId: this.id,
      available: enabled,
      status: enabled ? { state: 'idle' } : { state: 'error', lastError: 'Provider is not configured' },
      fallbackUsed: false,
      unavailableReason: enabled ? undefined : 'Provider is not configured',
      capabilities: this.capabilities,
    };
  }
}

class ContractOnlyAgentService implements AgentService {
  private status: AgentStatus = { state: 'idle' };

  constructor(private readonly provider: string, private readonly model: string) {}

  async *invoke(_context: ChatContext): AsyncIterable<AgentMessage> {
    this.status = { state: 'error', lastError: `Provider ${this.provider}/${this.model} adapter is contract-only` };
    throw new Error(`Provider ${this.provider}/${this.model} adapter is contract-only`);
  }

  getStatus(): AgentStatus {
    return this.status;
  }
}

class UnavailableAgentService implements AgentService {
  private status: AgentStatus;

  constructor(private readonly reason: string) {
    this.status = { state: 'error', lastError: reason };
  }

  async *invoke(_context: ChatContext): AsyncIterable<AgentMessage> {
    this.status = { state: 'error', lastError: this.reason };
    throw new Error(this.reason);
  }

  getStatus(): AgentStatus {
    return this.status;
  }
}

export class AgentRuntimeRegistry {
  private adapters = new Map<string, AgentProviderAdapter>();
  private fallbackEvents: Array<{ provider: string; model: string; reason: string; at: string }> = [];
  private metrics = {
    dispatchDurationMs: [] as number[],
    timeoutCount: 0,
    cancelCount: 0,
    failureCount: 0,
    providerFallbackCount: 0,
  };

  registerAdapter(adapter: AgentProviderAdapter): void {
    this.adapters.set(adapter.provider, adapter);
  }

  unregisterAdapter(provider: string): void {
    this.adapters.delete(provider);
  }

  resetMetrics(): void {
    this.fallbackEvents = [];
    this.metrics = {
      dispatchDurationMs: [],
      timeoutCount: 0,
      cancelCount: 0,
      failureCount: 0,
      providerFallbackCount: 0,
    };
  }

  getAdapter(provider: string): AgentProviderAdapter | undefined {
    return this.adapters.get(provider);
  }

  listAdapters() {
    return Array.from(this.adapters.values()).map((adapter) => ({
      id: adapter.id,
      provider: adapter.provider,
      runtime: adapter.runtime,
      capabilities: adapter.capabilities,
    }));
  }

  createService(config: AgentRuntimeAdapterConfig): AgentRuntimeRegistration {
    const provider = config.provider || 'mock';
    const model = config.model || 'mock';
    const adapter = this.adapters.get(provider);

    if (adapter) {
      try {
        return adapter.create({ ...config, provider, model });
      } catch (error: any) {
        if (!shouldFallbackToMock(config.parameters)) {
          throw error;
        }
        return this.createMockFallback(config, sanitizeReason(error?.message || 'Provider unavailable'));
      }
    }

    const reason = `Provider ${provider} is not registered`;
    if (shouldFallbackToMock(config.parameters)) {
      return this.createMockFallback({ ...config, provider, model }, reason);
    }

    throw new Error(reason);
  }

  health(provider: string, model: string): AgentRuntimeHealth {
    const adapter = this.adapters.get(provider);
    if (!adapter) {
      return {
        provider,
        model,
        adapterId: 'unregistered',
        available: false,
        status: { state: 'error', lastError: `Provider ${provider} is not registered` },
        fallbackUsed: false,
        unavailableReason: `Provider ${provider} is not registered`,
        capabilities: {
          invocation: false,
          stream: false,
          session: false,
          tools: false,
          cancel: false,
          fallback: false,
          safety: false,
          collaboration: false,
          models: [],
          protocol: 'unregistered',
        },
      };
    }

    return adapter.health({ provider, model });
  }

  getExternalProviderContract(): ExternalAgentProviderContract {
    return {
      invocation: {
        entrypoint: 'AgentService.invoke',
        requiresAgentInvocation: true,
        cancellation: 'AbortSignal',
      },
      stream: {
        events: ['text', 'tool_use', 'tool_result', 'error', 'done'],
        redactsSensitiveFields: true,
      },
      session: {
        requiredTraceFields: ['threadId', 'invocationId', 'sourceMessageId', 'providerSessionId'],
      },
      capability: {
        requiredFields: ['models', 'tools', 'stream', 'cancel', 'fallback', 'safety', 'collaboration'],
      },
      safety: {
        requiresAllowlist: true,
        forbidsSecretLogging: true,
      },
      collaboration: {
        orchestrationOwner: 'CollaborationRun',
        forbidProviderFanout: true,
      },
      cliAndRemoteRegistration: {
        registry: 'AgentRuntimeRegistry',
        forbidDirectRouteCalls: true,
      },
    };
  }

  recordDispatchDuration(durationMs: number): void {
    this.metrics.dispatchDurationMs.push(durationMs);
    if (this.metrics.dispatchDurationMs.length > 1000) {
      this.metrics.dispatchDurationMs.shift();
    }
  }

  recordTimeout(): void {
    this.metrics.timeoutCount += 1;
  }

  recordCancel(): void {
    this.metrics.cancelCount += 1;
  }

  recordFailure(): void {
    this.metrics.failureCount += 1;
  }

  getMetrics() {
    const durations = this.metrics.dispatchDurationMs;
    const averageDispatchDurationMs =
      durations.length === 0 ? 0 : Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length);
    return {
      dispatchCount: durations.length,
      averageDispatchDurationMs,
      timeoutCount: this.metrics.timeoutCount,
      cancelCount: this.metrics.cancelCount,
      failureCount: this.metrics.failureCount,
      providerFallbackCount: this.metrics.providerFallbackCount,
    };
  }

  getFallbackEvents() {
    return [...this.fallbackEvents];
  }

  private createMockFallback(config: AgentRuntimeAdapterConfig, reason: string): AgentRuntimeRegistration {
    const mock = this.adapters.get('mock');
    if (!mock) {
      throw new Error('Mock provider is not registered');
    }

    const fallback = mock.create({ ...config, provider: 'mock', model: 'mock' });
    this.metrics.providerFallbackCount += 1;
    const event = {
      provider: config.provider,
      model: config.model,
      reason,
      at: new Date().toISOString(),
    };
    this.fallbackEvents.push(event);
    console.warn(
      JSON.stringify({
        event: 'agent.provider.fallback',
        provider: config.provider,
        model: config.model,
        reason,
      })
    );

    return {
      service: fallback.service,
      metadata: {
        ...fallback.metadata,
        provider: config.provider,
        model: config.model,
        fallbackUsed: true,
        fallbackReason: reason,
        capabilities: {
          ...fallback.metadata.capabilities,
          fallback: true,
        },
      },
    };
  }
}

export const agentRuntimeRegistry = new AgentRuntimeRegistry();
agentRuntimeRegistry.registerAdapter(new MockProviderAdapter());
agentRuntimeRegistry.registerAdapter(
  new OpenAICompatibleProviderAdapter('openai', {
    baseUrl: 'https://api.openai.com/v1',
    apiKeyEnv: ['OPENAI_API_KEY'],
    models: ['gpt-4o-mini', 'gpt-4.1-mini'],
  })
);
agentRuntimeRegistry.registerAdapter(new OpenAICompatibleProviderAdapter('openai-compatible'));
agentRuntimeRegistry.registerAdapter(
  new AnthropicCompatibleProviderAdapter('anthropic', {
    baseUrl: 'https://api.anthropic.com/v1',
    apiKeyEnv: ['ANTHROPIC_API_KEY'],
    models: ['claude-3-5-haiku-latest', 'claude-3-5-sonnet-latest'],
  })
);
agentRuntimeRegistry.registerAdapter(new AnthropicCompatibleProviderAdapter('anthropic-compatible'));
agentRuntimeRegistry.registerAdapter(
  new OpenAICompatibleProviderAdapter('deepseek', {
    baseUrl: 'https://api.deepseek.com',
    apiKeyEnv: ['DEEPSEEK_API_KEY'],
    models: ['deepseek-v4-flash', 'deepseek-v4-pro', 'deepseek-chat', 'deepseek-reasoner'],
  })
);
agentRuntimeRegistry.registerAdapter(
  new OpenAICompatibleProviderAdapter('qwen', {
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKeyEnv: ['DASHSCOPE_API_KEY', 'QWEN_API_KEY'],
    models: ['qwen-plus', 'qwen-max', 'qwen-turbo'],
  })
);
agentRuntimeRegistry.registerAdapter(
  new OpenAICompatibleProviderAdapter('qwen-intl', {
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    apiKeyEnv: ['DASHSCOPE_API_KEY', 'QWEN_API_KEY'],
    models: ['qwen-plus', 'qwen-max', 'qwen-turbo'],
  })
);
agentRuntimeRegistry.registerAdapter(
  new OpenAICompatibleProviderAdapter('qwen-us', {
    baseUrl: 'https://dashscope-us.aliyuncs.com/compatible-mode/v1',
    apiKeyEnv: ['DASHSCOPE_API_KEY', 'QWEN_API_KEY'],
    models: ['qwen-plus', 'qwen-max', 'qwen-turbo'],
  })
);
agentRuntimeRegistry.registerAdapter(
  new OpenAICompatibleProviderAdapter('qwen-hk', {
    baseUrl: 'https://cn-hongkong.dashscope.aliyuncs.com/compatible-mode/v1',
    apiKeyEnv: ['DASHSCOPE_API_KEY', 'QWEN_API_KEY'],
    models: ['qwen-plus', 'qwen-max', 'qwen-turbo'],
  })
);
agentRuntimeRegistry.registerAdapter(
  new OpenAICompatibleProviderAdapter('glm', {
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    apiKeyEnv: ['ZHIPU_API_KEY', 'GLM_API_KEY', 'BIGMODEL_API_KEY'],
    models: ['glm-4-plus', 'glm-4-flash'],
  })
);
agentRuntimeRegistry.registerAdapter(
  new OpenAICompatibleProviderAdapter('hunyuan', {
    baseUrl: 'https://api.hunyuan.cloud.tencent.com',
    apiKeyEnv: ['HUNYUAN_API_KEY', 'TENCENT_HUNYUAN_API_KEY'],
    models: ['hunyuan-turbo', 'hunyuan-large'],
  })
);
agentRuntimeRegistry.registerAdapter(
  new OpenAICompatibleProviderAdapter('hunyuan-intl', {
    baseUrl: 'https://hunyuan.ai.intl.tencentcloudapi.com',
    apiKeyEnv: ['HUNYUAN_API_KEY', 'TENCENT_HUNYUAN_API_KEY'],
    models: ['hunyuan-turbo', 'hunyuan-large'],
  })
);
agentRuntimeRegistry.registerAdapter(
  new OpenAICompatibleProviderAdapter('ernie', {
    baseUrl: 'https://aip.baidubce.com/rpc/2.0/ai_custom/v1/wenxinworkshop/chat/completions',
    requestPath: '',
    apiKeyEnv: ['ERNIE_API_KEY', 'BAIDU_API_KEY'],
    models: ['ernie-4.0-turbo-8k', 'ernie-3.5-8k'],
  })
);
agentRuntimeRegistry.registerAdapter(
  new OpenAICompatibleProviderAdapter('kimi', {
    baseUrl: 'https://api.kimi.com/coding/v1',
    apiKeyEnv: ['KIMI_API_KEY'],
    models: ['kimi-for-coding'],
  })
);
agentRuntimeRegistry.registerAdapter(
  new OpenAICompatibleProviderAdapter('kimi-bailian-us', {
    baseUrl: 'https://dashscope-us.aliyuncs.com/compatible-mode/v1',
    apiKeyEnv: ['DASHSCOPE_API_KEY'],
    models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k'],
  })
);
agentRuntimeRegistry.registerAdapter(
  new OpenAICompatibleProviderAdapter('moonshot', {
    baseUrl: 'https://api.moonshot.cn/v1',
    apiKeyEnv: ['MOONSHOT_API_KEY', 'KIMI_API_KEY'],
    models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k'],
  })
);
agentRuntimeRegistry.registerAdapter(
  new OpenAICompatibleProviderAdapter('ollama', {
    baseUrl: 'http://127.0.0.1:11434/v1',
    allowMissingApiKey: true,
    models: ['llama3.1', 'qwen2.5-coder'],
  })
);
agentRuntimeRegistry.registerAdapter(new UnavailableExternalAdapter('remote', 'remote'));
agentRuntimeRegistry.registerAdapter(new UnavailableExternalAdapter('cli', 'cli'));

export function createAgentRuntime(config: AgentRuntimeAdapterConfig): AgentRuntimeRegistration {
  return agentRuntimeRegistry.createService(config);
}

export function createUnavailableAgentRuntime(config: AgentRuntimeAdapterConfig, reason: string): AgentRuntimeRegistration {
  return {
    service: new UnavailableAgentService(reason),
    metadata: {
      provider: config.provider || 'unknown',
      model: config.model || 'unknown',
      adapterId: 'unavailable',
      runtime: config.provider === 'cli' ? 'cli' : config.provider === 'remote' ? 'remote' : 'external',
      fallbackUsed: false,
      unavailableReason: reason,
      capabilities: {
        invocation: false,
        stream: false,
        session: false,
        tools: false,
        cancel: false,
        fallback: shouldFallbackToMock(config.parameters),
        safety: false,
        collaboration: false,
        models: [],
        protocol: 'unavailable',
      },
    },
  };
}
