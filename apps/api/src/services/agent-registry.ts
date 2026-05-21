import { AgentRuntimeHealth, AgentRuntimeMetadata, AgentService, AgentStatus } from '@agent-im/shared';

export class AgentRegistry {
  private agents = new Map<string, { service: AgentService; runtime: AgentRuntimeMetadata }>();

  register(agentUserId: string, service: AgentService, runtime?: AgentRuntimeMetadata): void {
    this.agents.set(agentUserId, {
      service,
      runtime:
        runtime ||
        {
          provider: 'custom',
          model: 'custom',
          adapterId: 'custom',
          runtime: 'external',
          fallbackUsed: false,
          capabilities: {
            invocation: true,
            stream: false,
            session: false,
            tools: false,
            cancel: false,
            fallback: false,
            safety: false,
            collaboration: false,
            models: [],
          },
        },
    });
  }

  unregister(agentUserId: string): void {
    this.agents.delete(agentUserId);
  }

  get(agentUserId: string): AgentService | undefined {
    return this.agents.get(agentUserId)?.service;
  }

  has(agentUserId: string): boolean {
    return this.agents.has(agentUserId);
  }

  list(): string[] {
    return Array.from(this.agents.keys());
  }

  getStatus(agentUserId: string): AgentStatus {
    const entry = this.agents.get(agentUserId);
    if (!entry) {
      return { state: 'error', lastError: 'Agent not registered' };
    }
    return entry.service.getStatus();
  }

  getRuntime(agentUserId: string): AgentRuntimeMetadata | null {
    return this.agents.get(agentUserId)?.runtime || null;
  }

  getHealth(agentUserId: string): AgentRuntimeHealth {
    const entry = this.agents.get(agentUserId);
    if (!entry) {
      return {
        provider: 'unknown',
        model: 'unknown',
        adapterId: 'unregistered',
        available: false,
        status: { state: 'error', lastError: 'Agent not registered' },
        fallbackUsed: false,
        unavailableReason: 'Agent not registered',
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
        },
      };
    }

    const status = entry.service.getStatus();
    return {
      provider: entry.runtime.provider,
      model: entry.runtime.model,
      adapterId: entry.runtime.adapterId,
      available: status.state !== 'error' && !entry.runtime.unavailableReason,
      status,
      fallbackUsed: entry.runtime.fallbackUsed,
      fallbackReason: entry.runtime.fallbackReason,
      unavailableReason: entry.runtime.unavailableReason,
      capabilities: entry.runtime.capabilities,
    };
  }
}

export const agentRegistry = new AgentRegistry();
