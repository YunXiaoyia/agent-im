import { AgentService, ChatContext, AgentMessage, AgentStatus } from '@agent-im/shared';

export class AgentRegistry {
  private agents = new Map<string, AgentService>();

  register(agentUserId: string, service: AgentService): void {
    this.agents.set(agentUserId, service);
  }

  unregister(agentUserId: string): void {
    this.agents.delete(agentUserId);
  }

  get(agentUserId: string): AgentService | undefined {
    return this.agents.get(agentUserId);
  }

  has(agentUserId: string): boolean {
    return this.agents.has(agentUserId);
  }

  list(): string[] {
    return Array.from(this.agents.keys());
  }

  getStatus(agentUserId: string): AgentStatus {
    const agent = this.agents.get(agentUserId);
    if (!agent) {
      return { state: 'error', lastError: 'Agent not registered' };
    }
    return agent.getStatus();
  }
}

export const agentRegistry = new AgentRegistry();
