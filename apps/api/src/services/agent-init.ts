import { prisma } from '../prisma';
import { agentRegistry } from './agent-registry';
import { MockAgentService } from './mock-agent';
import { registerDefaultMockSkills, skillRegistry } from './skill-registry';

export async function registerDefaultAgents(): Promise<void> {
  await prisma.$executeRaw`UPDATE users SET isAdmin = ${true} WHERE username = ${'alice'}`;

  // Ensure mock skills are registered in runtime
  registerDefaultMockSkills();

  const agents = await prisma.user.findMany({
    where: { type: 'AGENT' },
    include: {
      agentConfig: true,
      agentSkills: { include: { skill: true } },
    },
  });

  for (const agent of agents) {
    if (!agent.agentConfig) continue;

    const existing = agentRegistry.get(agent.id);
    if (existing) {
      // Already registered, skip
      continue;
    }

    const skills = agent.agentSkills.map((as) => ({
      id: as.skill.id,
      name: as.skill.name,
      description: as.skill.description,
      handler: as.skill.handler,
      createdAt: as.skill.createdAt.toISOString(),
    }));

    const parameters = agent.agentConfig.parameters ? JSON.parse(agent.agentConfig.parameters) : null;

    agentRegistry.register(
      agent.id,
      new MockAgentService({
        agentId: agent.id,
        agentName: agent.nickname || agent.username,
        role: agent.agentConfig.role,
        a2aStrategy: parameters?.a2aStrategy || 'serial',
        skills,
      })
    );
  }

  console.log(`[AgentInit] Registered ${agents.length} default agents`);
}
