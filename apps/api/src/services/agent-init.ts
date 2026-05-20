import { prisma } from '../prisma';
import { agentRegistry } from './agent-registry';
import { MockAgentService } from './mock-agent';

export async function registerDefaultAgents(): Promise<void> {
  const agents = await prisma.user.findMany({
    where: { type: 'AGENT' },
    include: { agentConfig: true },
  });

  for (const agent of agents) {
    if (!agent.agentConfig) continue;

    const existing = agentRegistry.get(agent.id);
    if (existing) {
      // Already registered, skip
      continue;
    }

    agentRegistry.register(
      agent.id,
      new MockAgentService({
        agentId: agent.id,
        agentName: agent.nickname || agent.username,
        role: agent.agentConfig.role,
      })
    );
  }

  console.log(`[AgentInit] Registered ${agents.length} default agents`);
}
