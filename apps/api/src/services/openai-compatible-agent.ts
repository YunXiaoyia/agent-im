import {
  AgentMessage,
  AgentRuntimeCapabilities,
  AgentRuntimeHealth,
  AgentService,
  AgentStatus,
  ChatContext,
  MessageDTO,
  SkillDTO,
} from '@agent-im/shared';
import {
  AgentProviderAdapter,
  AgentRuntimeAdapterConfig,
  AgentRuntimeKind,
  AgentRuntimeRegistration,
} from './agent-runtime';

const DEFAULT_CAPABILITIES: AgentRuntimeCapabilities = {
  invocation: true,
  stream: true,
  session: true,
  tools: false,
  cancel: true,
  fallback: false,
  safety: true,
  collaboration: false,
  models: [],
  protocol: 'openai-chat-completions',
};

interface ProviderDefaults {
  baseUrl?: string;
  requestPath?: string;
  apiKeyEnv?: string[];
  models?: string[];
  allowMissingApiKey?: boolean;
}

interface ResolvedConfig {
  provider: string;
  model: string;
  baseUrl: string;
  requestPath: string;
  apiKey?: string;
  temperature?: number;
  maxTokens?: number;
  stream: boolean;
}

function providerEnvKey(provider: string): string {
  return provider.toUpperCase().replace(/[^A-Z0-9]/g, '_');
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function isByteString(value: string): boolean {
  return [...value].every((char) => (char.codePointAt(0) || 0) <= 255);
}

function looksLikeUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    if (value === 'true') return true;
    if (value === 'false') return false;
  }
  return fallback;
}

function joinUrl(baseUrl: string, path: string): string {
  if (!path) {
    return baseUrl.replace(/\/+$/, '');
  }
  return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

function resolveApiKey(provider: string, parameters: Record<string, unknown> | null, defaults: ProviderDefaults): string | undefined {
  const explicitApiKey = asString(parameters?.apiKey);
  if (explicitApiKey) {
    if (!isByteString(explicitApiKey)) {
      throw new Error(`Provider ${provider} API key contains invalid characters`);
    }
    return explicitApiKey;
  }

  const providerKey = providerEnvKey(provider);
  const explicitEnv = asString(parameters?.apiKeyEnv);
  const candidates = [
    explicitEnv,
    `AGENT_PROVIDER_${providerKey}_API_KEY`,
    `AGENT_${providerKey}_API_KEY`,
    ...(defaults.apiKeyEnv || []),
  ].filter(Boolean) as string[];

  for (const name of candidates) {
    const value = process.env[name];
    if (value) {
      if (!isByteString(value)) {
        throw new Error(`Provider ${provider} API key from ${name} contains invalid characters`);
      }
      return value;
    }
  }
}

function resolveBaseUrl(provider: string, parameters: Record<string, unknown> | null, defaults: ProviderDefaults): string | undefined {
  const providerKey = providerEnvKey(provider);
  return (
    asString(parameters?.baseUrl) ||
    process.env[`AGENT_PROVIDER_${providerKey}_BASE_URL`] ||
    process.env[`AGENT_${providerKey}_BASE_URL`] ||
    defaults.baseUrl
  );
}

function resolveRequestPath(provider: string, parameters: Record<string, unknown> | null, defaults: ProviderDefaults): string {
  const providerKey = providerEnvKey(provider);
  return (
    asString(parameters?.requestPath) ??
    process.env[`AGENT_PROVIDER_${providerKey}_REQUEST_PATH`] ??
    process.env[`AGENT_${providerKey}_REQUEST_PATH`] ??
    defaults.requestPath ??
    '/chat/completions'
  );
}

function resolveConfig(config: AgentRuntimeAdapterConfig, defaults: ProviderDefaults): ResolvedConfig {
  const parameters = config.parameters || null;
  if (looksLikeUrl(config.model)) {
    throw new Error(`Provider ${config.provider} model must be a model name, not a URL`);
  }

  const explicitApiKey = asString(parameters?.apiKey);
  if (explicitApiKey && (explicitApiKey === config.model || looksLikeUrl(explicitApiKey))) {
    throw new Error(`Provider ${config.provider} API key must be a secret key, not a model name or URL`);
  }

  const baseUrl = resolveBaseUrl(config.provider, parameters, defaults);
  if (!baseUrl) {
    throw new Error(`Provider ${config.provider} baseUrl is not configured`);
  }

  const apiKey = resolveApiKey(config.provider, parameters, defaults);
  if (!apiKey && !defaults.allowMissingApiKey && parameters?.allowMissingApiKey !== true) {
    throw new Error(`Provider ${config.provider} API key is not configured`);
  }

  return {
    provider: config.provider,
    model: config.model,
    baseUrl,
    requestPath: resolveRequestPath(config.provider, parameters, defaults),
    apiKey,
    temperature: asNumber(parameters?.temperature),
    maxTokens: asNumber(parameters?.maxTokens),
    stream: asBoolean(parameters?.stream, true),
  };
}

function rolePrompt(role: string, agentName: string, skills: SkillDTO[] = []): string {
  const skillList = skills.length > 0 ? skills.map((skill) => skill.name).join(', ') : 'none';
  return [
    `You are ${agentName}, an AI teammate in AgentHub IM.`,
    `Your role is ${role}.`,
    'Answer the user directly, be concise, and produce actionable work.',
    `Available skill labels: ${skillList}.`,
  ].join('\n');
}

function serializeMessage(message: MessageDTO): string {
  const sender = message.sender.nickname || message.sender.username;
  return `${sender}: ${message.content}`;
}

function serializeHandoffDigest(context: ChatContext): string | null {
  const digest = context.handoffDigest;
  if (!digest) {
    return null;
  }

  const artifactRefs =
    digest.artifactRefs.length > 0
      ? digest.artifactRefs.map((artifact) => `${artifact.kind}:${artifact.title}#v${artifact.version}`).join(', ')
      : 'none';
  return [
    'Handoff digest:',
    `Summary: ${digest.summary}`,
    `Task goal: ${digest.taskGoal}`,
    digest.workspace
      ? `Run workspace: ${digest.workspace.relativePath}; read=${digest.workspace.permissions.canRead}; write=${digest.workspace.permissions.canWrite}; execute=${digest.workspace.permissions.canExecute}; allowed commands=${digest.workspace.permissions.commandAllowlist.join(', ') || 'none'}`
      : null,
    `Completed conclusions: ${digest.completedConclusions.join('; ') || 'none'}`,
    `Open questions: ${digest.openQuestions.join('; ') || 'none'}`,
    `Artifact refs: ${artifactRefs}`,
    `Role constraints: ${digest.roleConstraints.join('; ') || 'none'}`,
  ]
    .filter(Boolean)
    .join('\n');
}

function toChatMessages(config: AgentRuntimeAdapterConfig, context: ChatContext) {
  const systemPrompt = config.systemPrompt || rolePrompt(config.role, config.agentName, config.skills);
  const handoffDigest = serializeHandoffDigest(context);
  const recentMessages = context.messages.slice(-20).map((message) => ({
    role: message.sender.type === 'AGENT' ? 'assistant' : 'user',
    content: serializeMessage(message),
  }));

  return [
    { role: 'system', content: systemPrompt },
    ...(handoffDigest ? [{ role: 'system', content: handoffDigest }] : []),
    ...recentMessages,
  ];
}

function parseStreamingContent(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const choices = (payload as any).choices;
  if (!Array.isArray(choices)) return '';
  return choices
    .map((choice) => choice?.delta?.content || choice?.message?.content || '')
    .filter(Boolean)
    .join('');
}

function parseNonStreamingContent(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const choices = (payload as any).choices;
  if (!Array.isArray(choices)) return '';
  return choices
    .map((choice) => choice?.message?.content || choice?.text || '')
    .filter(Boolean)
    .join('\n');
}

export class OpenAICompatibleAgentService implements AgentService {
  private status: AgentStatus = { state: 'idle' };
  private readonly resolved: ResolvedConfig;

  constructor(private readonly config: AgentRuntimeAdapterConfig, defaults: ProviderDefaults) {
    this.resolved = resolveConfig(config, defaults);
  }

  async *invoke(context: ChatContext): AsyncIterable<AgentMessage> {
    this.status = { state: 'busy' };
    try {
      const response = await fetch(joinUrl(this.resolved.baseUrl, this.resolved.requestPath), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(this.resolved.apiKey ? { authorization: `Bearer ${this.resolved.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: this.resolved.model,
          messages: toChatMessages(this.config, context),
          stream: this.resolved.stream,
          ...(this.resolved.temperature !== undefined ? { temperature: this.resolved.temperature } : {}),
          ...(this.resolved.maxTokens !== undefined ? { max_tokens: this.resolved.maxTokens } : {}),
          metadata: {
            thread_id: context.threadId,
            invocation_id: context.invocationId,
            source_message_id: context.sourceMessageId,
            provider_session_id: context.providerSessionId,
          },
        }),
        signal: context.abortSignal as any,
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`Provider ${this.resolved.provider} returned ${response.status}: ${body.slice(0, 300)}`);
      }

      if (!this.resolved.stream) {
        const payload = await response.json();
        const content = parseNonStreamingContent(payload);
        if (content) yield { type: 'text', content };
        yield { type: 'done' };
        this.status = { state: 'idle' };
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error(`Provider ${this.resolved.provider} did not return a readable stream`);
      }

      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data:')) continue;

          const data = trimmed.slice('data:'.length).trim();
          if (data === '[DONE]') {
            yield { type: 'done' };
            this.status = { state: 'idle' };
            return;
          }

          const content = parseStreamingContent(JSON.parse(data));
          if (content) {
            yield { type: 'text', content };
          }
        }
      }

      yield { type: 'done' };
      this.status = { state: 'idle' };
    } catch (error: any) {
      const message = error?.name === 'AbortError' ? 'Invocation aborted' : error?.message || 'Provider invocation failed';
      this.status = { state: 'error', lastError: message };
      throw new Error(message);
    }
  }

  getStatus(): AgentStatus {
    return this.status;
  }
}

export class OpenAICompatibleProviderAdapter implements AgentProviderAdapter {
  id: string;
  runtime: AgentRuntimeKind = 'external';
  capabilities: AgentRuntimeCapabilities;

  constructor(public provider: string, private readonly defaults: ProviderDefaults = {}) {
    this.id = `${provider}-openai-compatible`;
    this.capabilities = {
      ...DEFAULT_CAPABILITIES,
      models: defaults.models || [],
      tools: false,
    };
  }

  create(config: AgentRuntimeAdapterConfig): AgentRuntimeRegistration {
    const service = new OpenAICompatibleAgentService(config, this.defaults);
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
    try {
      const resolved = resolveConfig(
        {
          agentId: 'health',
          agentName: 'health',
          role: 'HEALTH',
          provider: config.provider,
          model: config.model,
          parameters: null,
        },
        this.defaults
      );
      return {
        provider: config.provider,
        model: config.model,
        adapterId: this.id,
        available: true,
        status: { state: 'idle' },
        fallbackUsed: false,
        capabilities: {
          ...this.capabilities,
          models: this.capabilities.models.includes(resolved.model)
            ? this.capabilities.models
            : [...this.capabilities.models, resolved.model],
        },
      };
    } catch (error: any) {
      return {
        provider: config.provider,
        model: config.model,
        adapterId: this.id,
        available: false,
        status: { state: 'error', lastError: error?.message || 'Provider unavailable' },
        fallbackUsed: false,
        unavailableReason: error?.message || 'Provider unavailable',
        capabilities: this.capabilities,
      };
    }
  }
}
