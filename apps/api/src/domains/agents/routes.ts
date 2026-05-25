import { FastifyInstance } from 'fastify';
import { prisma } from '../../prisma';
import { agentRegistry } from '../../services/agent-registry';
import { agentRuntimeRegistry, createAgentRuntime } from '../../services/agent-runtime';
import { registerDefaultMockSkills } from '../../services/skill-registry';
import { createAuditLog } from '../../services/audit-log';
import { syncAgentPresenceFromConfig } from '../../services/presence';

function parseParameters(value: string | null | undefined): Record<string, unknown> | null {
  if (!value) return null;
  return JSON.parse(value);
}

function sanitizeParameters(parameters: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!parameters) return null;
  const sanitized = { ...parameters };
  if (typeof sanitized.apiKey === 'string' && sanitized.apiKey.length > 0) {
    sanitized.apiKey = '***';
  }
  return sanitized;
}

function mergeAgentParameters(
  existingValue: string | null | undefined,
  nextParameters: Record<string, unknown> | null | undefined
): string | null {
  if (nextParameters === null) {
    return null;
  }

  const existingParameters = parseParameters(existingValue) || {};
  const merged = nextParameters ? { ...nextParameters } : {};
  const existingApiKey = existingParameters.apiKey;

  if (
    typeof existingApiKey === 'string' &&
    existingApiKey.length > 0 &&
    (typeof merged.apiKey !== 'string' || merged.apiKey.length === 0 || merged.apiKey === '***')
  ) {
    merged.apiKey = existingApiKey;
  }

  return JSON.stringify(merged);
}

export async function agentRoutes(app: FastifyInstance) {
  // Ensure mock skills are registered
  registerDefaultMockSkills();

  // List agents with their configs and skills
  app.get('/', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const agents = await prisma.user.findMany({
      where: { type: 'AGENT' },
      include: {
        agentConfig: true,
        agentSkills: { include: { skill: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    return reply.send({
      agents: agents.map((a) => ({
        id: a.id,
        username: a.username,
        nickname: a.nickname,
        type: a.type,
        status: a.status,
        createdAt: a.createdAt.toISOString(),
        config: a.agentConfig
          ? {
              id: a.agentConfig.id,
              userId: a.agentConfig.userId,
              role: a.agentConfig.role,
              provider: a.agentConfig.provider,
              model: a.agentConfig.model,
              systemPrompt: a.agentConfig.systemPrompt,
              parameters: sanitizeParameters(parseParameters(a.agentConfig.parameters)),
              createdAt: a.agentConfig.createdAt.toISOString(),
              updatedAt: a.agentConfig.updatedAt.toISOString(),
            }
          : null,
        skills: a.agentSkills.map((as) => ({
          id: as.skill.id,
          name: as.skill.name,
          description: as.skill.description,
          handler: as.skill.handler,
          createdAt: as.skill.createdAt.toISOString(),
        })),
      })),
    });
  });

  app.get('/runtime/contract', { preHandler: [(app as any).authenticate, (app as any).requireAdmin] }, async () => {
    return {
      adapters: agentRuntimeRegistry.listAdapters(),
      contract: agentRuntimeRegistry.getExternalProviderContract(),
      metrics: agentRuntimeRegistry.getMetrics(),
      fallbackEvents: agentRuntimeRegistry.getFallbackEvents(),
    };
  });

  app.get('/runtime/health', { preHandler: [(app as any).authenticate] }, async (request) => {
    const { provider = 'mock', model = 'mock' } = request.query as any;
    return { health: agentRuntimeRegistry.health(provider, model) };
  });

  app.get('/:id/status', { preHandler: [(app as any).authenticate, (app as any).requireAdmin] }, async (request, reply) => {
    const { id } = request.params as any;
    const user = await prisma.user.findUnique({ where: { id }, include: { agentConfig: true } });
    if (!user || user.type !== 'AGENT') {
      return reply.status(404).send({ error: 'Agent not found' });
    }

    return {
      agentId: id,
      config: user.agentConfig
        ? {
            provider: user.agentConfig.provider,
            model: user.agentConfig.model,
            role: user.agentConfig.role,
          }
        : null,
      runtime: agentRegistry.getHealth(id),
    };
  });

  // Create agent
  app.post('/', { preHandler: [(app as any).authenticate, (app as any).requireAdmin] }, async (request, reply) => {
    const actorId = (request as any).user.userId;
    const { username, nickname, role, provider, model, skills, systemPrompt, parameters } = request.body as any;

    if (!username || !role) {
      return reply.status(400).send({ error: 'Username and role are required' });
    }

    const existing = await prisma.user.findUnique({ where: { username } });
    if (existing) {
      await createAuditLog({
        actorId,
        action: 'agent.create',
        targetType: 'AGENT',
        targetId: existing.id,
        success: false,
        metadata: { reason: 'duplicate-username', username },
      });
      return reply.status(409).send({ error: 'Username already exists' });
    }

    const user = await prisma.user.create({
      data: {
        username,
        password: null,
        nickname: nickname || username,
        type: 'AGENT',
        status: 'OFFLINE',
      },
    });

    const config = await prisma.agentConfig.create({
      data: {
        userId: user.id,
        role,
        provider: provider || 'mock',
        model: model || 'mock',
        systemPrompt: systemPrompt || null,
        parameters: parameters !== undefined ? JSON.stringify(parameters) : null,
      },
    });

    // Bind skills if provided
    const boundSkills: { id: string; name: string; description: string | null; handler: string; createdAt: string }[] = [];
    if (skills && Array.isArray(skills)) {
      for (const skillName of skills) {
        const skill = await prisma.skill.findUnique({ where: { name: skillName } });
        if (skill) {
          await prisma.agentSkill.create({
            data: { agentId: user.id, skillId: skill.id },
          });
          boundSkills.push({
            id: skill.id,
            name: skill.name,
            description: skill.description,
            handler: skill.handler,
            createdAt: skill.createdAt.toISOString(),
          });
        }
      }
    }

    let runtime;
    try {
      runtime = createAgentRuntime({
        agentId: user.id,
        agentName: user.nickname || user.username,
        role,
        provider: provider || 'mock',
        model: model || 'mock',
        systemPrompt: systemPrompt || null,
        parameters: parameters || null,
        skills: boundSkills,
      });
    } catch (error: any) {
      await prisma.user.delete({ where: { id: user.id } });
      await createAuditLog({
        actorId,
        action: 'agent.create',
        targetType: 'AGENT',
        targetId: user.id,
        success: false,
        metadata: {
          reason: 'runtime-unavailable',
          provider: provider || 'mock',
          model: model || 'mock',
          message: error?.message || 'Unknown runtime error',
        },
      });
      return reply.status(400).send({
        error: 'Agent runtime unavailable',
        reason: error?.message || 'Unknown runtime error',
      });
    }
    agentRegistry.register(user.id, runtime.service, runtime.metadata);

    await createAuditLog({
      actorId,
      action: 'agent.create',
      targetType: 'AGENT',
      targetId: user.id,
      metadata: { username, role, provider: provider || 'mock', model: model || 'mock', runtime: runtime.metadata },
    });

    return reply.status(201).send({
      agent: {
        id: user.id,
        username: user.username,
        nickname: user.nickname,
        type: user.type,
        status: user.status,
        createdAt: user.createdAt.toISOString(),
        config: {
          id: config.id,
          userId: config.userId,
          role: config.role,
          provider: config.provider,
          model: config.model,
          systemPrompt: config.systemPrompt,
          parameters: sanitizeParameters(parameters || null),
          createdAt: config.createdAt.toISOString(),
          updatedAt: config.updatedAt.toISOString(),
        },
        skills: boundSkills,
      },
    });
  });

  // Update agent
  app.put('/:id', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const actorId = (request as any).user.userId;
    const { id } = request.params as any;
    const { nickname, role, provider, model, systemPrompt, parameters, skills } = request.body as any;

    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        agentConfig: true,
        agentSkills: { include: { skill: true } },
      },
    });

    if (!user || user.type !== 'AGENT') {
      await createAuditLog({
        actorId,
        action: 'agent.update',
        targetType: 'AGENT',
        targetId: id,
        success: false,
        metadata: { reason: 'not-found' },
      });
      return reply.status(404).send({ error: 'Agent not found' });
    }

    await prisma.user.update({
      where: { id },
      data: { nickname: nickname !== undefined ? nickname : user.nickname },
    });

    if (user.agentConfig) {
      await prisma.agentConfig.update({
        where: { userId: id },
        data: {
          role: role !== undefined ? role : user.agentConfig.role,
          provider: provider !== undefined ? provider : user.agentConfig.provider,
          model: model !== undefined ? model : user.agentConfig.model,
          systemPrompt: systemPrompt !== undefined ? systemPrompt : user.agentConfig.systemPrompt,
          parameters:
            parameters !== undefined
              ? mergeAgentParameters(user.agentConfig.parameters, parameters)
              : user.agentConfig.parameters,
        },
      });
    }

    // Update skill bindings if provided
    let updatedSkills = user.agentSkills.map((as) => ({
      id: as.skill.id,
      name: as.skill.name,
      description: as.skill.description,
      handler: as.skill.handler,
      createdAt: as.skill.createdAt.toISOString(),
    }));

    if (skills !== undefined && Array.isArray(skills)) {
      await prisma.agentSkill.deleteMany({ where: { agentId: id } });
      const newSkills: typeof updatedSkills = [];
      for (const skillName of skills) {
        const skill = await prisma.skill.findUnique({ where: { name: skillName } });
        if (skill) {
          await prisma.agentSkill.create({
            data: { agentId: id, skillId: skill.id },
          });
          newSkills.push({
            id: skill.id,
            name: skill.name,
            description: skill.description,
            handler: skill.handler,
            createdAt: skill.createdAt.toISOString(),
          });
        }
      }
      updatedSkills = newSkills;
    }

    if (
      role !== undefined ||
      nickname !== undefined ||
      provider !== undefined ||
      model !== undefined ||
      systemPrompt !== undefined ||
      parameters !== undefined ||
      skills !== undefined
    ) {
      const nextConfig = await prisma.agentConfig.findUnique({ where: { userId: id } });
      if (!nextConfig) {
        return reply.status(400).send({ error: 'Agent config missing' });
      }
      let runtime;
      try {
        runtime = createAgentRuntime({
          agentId: id,
          agentName: nickname || user.nickname || user.username,
          role: nextConfig.role,
          provider: nextConfig.provider,
          model: nextConfig.model,
          systemPrompt: nextConfig.systemPrompt,
          parameters: parseParameters(nextConfig.parameters),
          skills: updatedSkills,
        });
      } catch (error: any) {
        await createAuditLog({
          actorId,
          action: 'agent.update',
          targetType: 'AGENT',
          targetId: id,
          success: false,
          metadata: {
            reason: 'runtime-unavailable',
            provider: nextConfig.provider,
            model: nextConfig.model,
            message: error?.message || 'Unknown runtime error',
          },
        });
        return reply.status(400).send({
          error: 'Agent runtime unavailable',
          reason: error?.message || 'Unknown runtime error',
        });
      }
      agentRegistry.unregister(id);
      agentRegistry.register(id, runtime.service, runtime.metadata);
      await syncAgentPresenceFromConfig();
    }

    await createAuditLog({
      actorId,
      action: 'agent.update',
      targetType: 'AGENT',
      targetId: id,
      metadata: {
        nickname: nickname !== undefined ? nickname : user.nickname,
        role: role !== undefined ? role : user.agentConfig?.role,
        provider: provider !== undefined ? provider : user.agentConfig?.provider,
        model: model !== undefined ? model : user.agentConfig?.model,
      },
    });

    const updated = await prisma.user.findUnique({
      where: { id },
      include: {
        agentConfig: true,
        agentSkills: { include: { skill: true } },
      },
    });

    return reply.send({
      agent: {
        id: updated!.id,
        username: updated!.username,
        nickname: updated!.nickname,
        type: updated!.type,
        status: updated!.status,
        createdAt: updated!.createdAt.toISOString(),
        config: updated!.agentConfig
          ? {
              id: updated!.agentConfig.id,
              userId: updated!.agentConfig.userId,
              role: updated!.agentConfig.role,
              provider: updated!.agentConfig.provider,
              model: updated!.agentConfig.model,
              systemPrompt: updated!.agentConfig.systemPrompt,
              parameters: sanitizeParameters(parseParameters(updated!.agentConfig.parameters)),
              createdAt: updated!.agentConfig.createdAt.toISOString(),
              updatedAt: updated!.agentConfig.updatedAt.toISOString(),
            }
          : null,
        skills: updated!.agentSkills.map((as) => ({
          id: as.skill.id,
          name: as.skill.name,
          description: as.skill.description,
          handler: as.skill.handler,
          createdAt: as.skill.createdAt.toISOString(),
        })),
      },
    });
  });

  // Delete agent
  app.delete('/:id', { preHandler: [(app as any).authenticate, (app as any).requireAdmin] }, async (request, reply) => {
    const actorId = (request as any).user.userId;
    const { id } = request.params as any;

    const user = await prisma.user.findUnique({ where: { id } });
    if (!user || user.type !== 'AGENT') {
      await createAuditLog({
        actorId,
        action: 'agent.delete',
        targetType: 'AGENT',
        targetId: id,
        success: false,
        metadata: { reason: 'not-found' },
      });
      return reply.status(404).send({ error: 'Agent not found' });
    }

    agentRegistry.unregister(id);
    await prisma.agentSkill.deleteMany({ where: { agentId: id } });
    await prisma.agentConfig.deleteMany({ where: { userId: id } });
    await prisma.user.delete({ where: { id } });

    await createAuditLog({
      actorId,
      action: 'agent.delete',
      targetType: 'AGENT',
      targetId: id,
      metadata: { username: user.username },
    });

    return reply.status(204).send();
  });

  // Invoke agent manually (for testing)
  app.post('/:id/invoke', { preHandler: [(app as any).authenticate, (app as any).requireAdmin] }, async (request, reply) => {
    const actorId = (request as any).user.userId;
    const { id } = request.params as any;
    const { threadId, messages, mentionedBy, availableAgents, depth, cancelInvocationId } = request.body as any;

    const user = await prisma.user.findUnique({ where: { id } });
    if (!user || user.type !== 'AGENT') {
      await createAuditLog({
        actorId,
        action: 'agent.invoke',
        targetType: 'AGENT',
        targetId: id,
        success: false,
        metadata: { reason: 'not-found' },
      });
      return reply.status(404).send({ error: 'Agent not found' });
    }

    const agent = agentRegistry.get(id);
    if (!agent) {
      await createAuditLog({
        actorId,
        action: 'agent.invoke',
        targetType: 'AGENT',
        targetId: id,
        success: false,
        metadata: { reason: 'service-not-registered' },
      });
      return reply.status(400).send({ error: 'Agent service not registered' });
    }

    if (cancelInvocationId) {
      return reply.status(400).send({ error: 'Manual cancel is not supported through agent invoke' });
    }

    const runtime = agentRegistry.getRuntime(id);
    if (runtime && runtime.runtime !== 'mock') {
      await createAuditLog({
        actorId,
        action: 'agent.invoke',
        targetType: 'AGENT',
        targetId: id,
        threadId: threadId || null,
        success: false,
        metadata: { reason: 'manual-invoke-forbidden-for-external-runtime', runtime },
      });
      return reply.status(400).send({
        error: 'Manual invoke is only available for mock runtime. Use thread message dispatch for external providers.',
      });
    }

    const context = {
      threadId: threadId || 'test-thread',
      messages: messages || [],
      mentionedBy: mentionedBy || 'human',
      availableAgents: availableAgents || [],
      depth: depth || 0,
    };

    const chunks: string[] = [];
    let a2aCount = 0;
    for await (const msg of agent.invoke(context)) {
      if (msg.type === 'text') {
        chunks.push(msg.content);
      } else if (msg.type === 'a2a_handoff') {
        a2aCount += 1;
      }
    }

    await createAuditLog({
      actorId,
      action: 'agent.invoke',
      targetType: 'AGENT',
      targetId: id,
      threadId: threadId || null,
      metadata: { depth: depth || 0, messageCount: Array.isArray(messages) ? messages.length : 0, a2aCount },
    });

    return reply.send({
      response: chunks.join(''),
      agentId: id,
      agentName: user.nickname || user.username,
    });
  });
}
