import { prisma } from '../prisma';
import { agentRegistry } from './agent-registry';
import { getSocketServer } from '../websocket';
import type { MessageDTO, AgentMessage } from '@agent-im/shared';
import { createAuditLog } from './audit-log';

export interface DispatchContext {
  threadId: string;
  senderId: string;
  content: string;
  mentions: string[];
}

export interface DispatchResult {
  dispatchedAgentIds: string[];
  skippedAgents: Array<{
    agentUserId: string;
    reason: 'not-agent' | 'not-thread-member' | 'service-not-registered';
  }>;
}

/**
 * Parse mentions from content by looking for @username patterns.
 * Returns a deduplicated array of user IDs.
 */
export async function parseMentions(content: string, explicitMentions: string[] = []): Promise<string[]> {
  const mentionSet = new Set<string>(explicitMentions || []);

  // Parse @username from content
  const mentionRegex = /@([a-zA-Z0-9_\-\u4e00-\u9fa5]+)/g;
  const usernames: string[] = [];
  let match;
  while ((match = mentionRegex.exec(content)) !== null) {
    usernames.push(match[1]);
  }

  if (usernames.length > 0) {
    const users = await prisma.user.findMany({
      where: { username: { in: usernames } },
      select: { id: true, username: true },
    });
    for (const user of users) {
      mentionSet.add(user.id);
    }
  }

  return Array.from(mentionSet);
}

/**
 * Dispatch agent responses for mentioned agents in a thread.
 */
export async function dispatchAgents(context: DispatchContext): Promise<DispatchResult> {
  const { threadId, senderId, content, mentions } = context;
  const result: DispatchResult = {
    dispatchedAgentIds: [],
    skippedAgents: [],
  };

  if (!mentions || mentions.length === 0) {
    return result;
  }

  // Verify thread exists and get members
  const thread = await prisma.thread.findUnique({
    where: { id: threadId },
    include: { members: { include: { user: true } } },
  });

  if (!thread) {
    console.error('[AgentDispatcher] Thread not found:', threadId);
    return result;
  }

  const memberIds = new Set(thread.members.map((m) => m.userId));
  const availableAgents = thread.members
    .filter((m) => m.user.type === 'AGENT')
    .map((m) => m.userId);

  for (const agentUserId of mentions) {
    // Only dispatch to agents
    const agentUser = await prisma.user.findUnique({ where: { id: agentUserId } });
    if (!agentUser || agentUser.type !== 'AGENT') {
      result.skippedAgents.push({ agentUserId, reason: 'not-agent' });
      continue;
    }

    if (!memberIds.has(agentUserId)) {
      result.skippedAgents.push({ agentUserId, reason: 'not-thread-member' });
      await emitSystemMessage(
        threadId,
        `Agent ${agentUser.nickname || agentUser.username} is not in this thread. Please invite the agent explicitly before using @mention.`
      );
      await createAuditLog({
        actorId: senderId,
        action: 'agent.dispatch.blocked',
        targetType: 'AGENT',
        targetId: agentUserId,
        threadId,
        success: false,
        metadata: { reason: 'not-thread-member' },
      });
      continue;
    }

    const agentService = agentRegistry.get(agentUserId);
    if (!agentService) {
      result.skippedAgents.push({ agentUserId, reason: 'service-not-registered' });
      console.error('[AgentDispatcher] Agent service not registered:', agentUserId);
      await emitSystemMessage(threadId, `Agent ${agentUser.nickname || agentUser.username} is not available.`);
      continue;
    }

    // Build context and run agent in background
    // Fire-and-forget: do not await so WebSocket response is not blocked
    runAgentInvocation(agentUserId, agentUser.nickname || agentUser.username, threadId, senderId, availableAgents).catch((err: any) => {
      console.error('[AgentDispatcher] Agent invocation error:', err);
    });
    result.dispatchedAgentIds.push(agentUserId);
  }

  return result;
}

async function runAgentInvocation(
  agentUserId: string,
  agentName: string,
  threadId: string,
  mentionedBy: string,
  availableAgents: string[],
  depth = 0
): Promise<void> {
  const io = getSocketServer();

  try {
    // Fetch recent messages for context
    const recentMessages = await prisma.message.findMany({
      where: { threadId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { sender: true },
    });

    const messageDtos: MessageDTO[] = recentMessages.reverse().map((m) => ({
      id: m.id,
      threadId: m.threadId,
      senderId: m.senderId,
      sender: {
        id: m.sender.id,
        username: m.sender.username,
        nickname: m.sender.nickname,
        type: m.sender.type as any,
        status: m.sender.status as any,
        createdAt: m.sender.createdAt.toISOString(),
      },
      type: m.type as any,
      content: m.content,
      mentions: m.mentions ? JSON.parse(m.mentions) : [],
      createdAt: m.createdAt.toISOString(),
    }));

    // Load agent skills for context enrichment
    const agentSkills = await prisma.agentSkill.findMany({
      where: { agentId: agentUserId },
      include: { skill: true },
    });
    const skillDtos = agentSkills.map((as) => ({
      id: as.skill.id,
      name: as.skill.name,
      description: as.skill.description,
      handler: as.skill.handler,
      createdAt: as.skill.createdAt.toISOString(),
    }));

    const chatContext = {
      threadId,
      messages: messageDtos,
      mentionedBy,
      availableAgents,
      depth,
      skills: skillDtos,
    };

    // Create placeholder message
    const placeholder = await prisma.message.create({
      data: {
        threadId,
        senderId: agentUserId,
        content: '',
        type: 'TEXT',
      },
      include: { sender: true },
    });

    // Broadcast agent:typing
    io?.to(`thread:${threadId}`).emit('agent:typing', {
      agentId: agentUserId,
      agentName,
      threadId,
    });

    const agent = agentRegistry.get(agentUserId);
    if (!agent) {
      throw new Error('Agent not registered');
    }

    const chunks: string[] = [];
    let hasA2a = false;
    let a2aTarget: string | null = null;
    let a2aMessage: string | null = null;

    // Invoke with timeout protection (60s default)
    const timeoutMs = 60000;
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('Agent invocation timeout')), timeoutMs);
    });

    const invokePromise = (async () => {
      for await (const msg of agent.invoke(chatContext)) {
        if (msg.type === 'text') {
          chunks.push(msg.content);
          io?.to(`thread:${threadId}`).emit('message:stream', {
            messageId: placeholder.id,
            threadId,
            agentId: agentUserId,
            chunk: msg.content,
          });
        } else if (msg.type === 'a2a_handoff') {
          hasA2a = true;
          a2aTarget = msg.targetAgentId;
          a2aMessage = msg.message;
        }
      }
    })();

    await Promise.race([invokePromise, timeoutPromise]);

    const fullContent = chunks.join('');

    // Update placeholder with full content
    await prisma.message.update({
      where: { id: placeholder.id },
      data: { content: fullContent || '(no response)' },
    });

    const updated = await prisma.message.findUnique({
      where: { id: placeholder.id },
      include: { sender: true },
    });

    if (updated) {
      const messageDto: MessageDTO = {
        id: updated.id,
        threadId: updated.threadId,
        senderId: updated.senderId,
        sender: {
          id: updated.sender.id,
          username: updated.sender.username,
          nickname: updated.sender.nickname,
          type: updated.sender.type as any,
          status: updated.sender.status as any,
          createdAt: updated.sender.createdAt.toISOString(),
        },
        type: updated.type as any,
        content: updated.content,
        mentions: updated.mentions ? JSON.parse(updated.mentions) : [],
        createdAt: updated.createdAt.toISOString(),
      };

      io?.to(`thread:${threadId}`).emit('message:new', messageDto);
    }

    // Handle A2A handoff if depth < 1
    if (hasA2a && a2aTarget && depth < 1) {
      // Determine strategy from agent config (default serial)
      const agentConfig = await prisma.agentConfig.findUnique({ where: { userId: agentUserId } });
      const strategy = (agentConfig?.parameters ? JSON.parse(agentConfig.parameters)?.a2aStrategy : null) || 'serial';

      const otherAgents = availableAgents.filter((id) => id !== agentUserId);

      if (strategy === 'parallel' && otherAgents.length > 0) {
        // Parallel: dispatch to all other agents simultaneously
        for (const targetId of otherAgents) {
          io?.to(`thread:${threadId}`).emit('agent:a2a', {
            fromAgentId: agentUserId,
            toAgentId: targetId,
            threadId,
            content: a2aMessage || '',
          });

          const targetUser = await prisma.user.findUnique({ where: { id: targetId } });
          if (targetUser && targetUser.type === 'AGENT') {
            const isMember = await prisma.threadMember.findUnique({
              where: { threadId_userId: { threadId, userId: targetId } },
            });
            if (!isMember) {
              await prisma.threadMember.create({
                data: { threadId, userId: targetId },
              });
            }

            // Fire-and-forget parallel invocation
            runAgentInvocation(targetId, targetUser.nickname || targetUser.username, threadId, agentUserId, availableAgents, depth + 1).catch((err: any) => {
              console.error('[AgentDispatcher] Parallel A2A invocation error:', err);
            });
          }
        }
      } else {
        // Serial: dispatch only to the specified target
        io?.to(`thread:${threadId}`).emit('agent:a2a', {
          fromAgentId: agentUserId,
          toAgentId: a2aTarget,
          threadId,
          content: a2aMessage || '',
        });

        const targetUser = await prisma.user.findUnique({ where: { id: a2aTarget } });
        if (targetUser && targetUser.type === 'AGENT') {
          const isMember = await prisma.threadMember.findUnique({
            where: { threadId_userId: { threadId, userId: a2aTarget } },
          });
          if (!isMember) {
            await prisma.threadMember.create({
              data: { threadId, userId: a2aTarget },
            });
          }

          await runAgentInvocation(a2aTarget, targetUser.nickname || targetUser.username, threadId, agentUserId, availableAgents, depth + 1);
        }
      }
    }
  } catch (err: any) {
    console.error('[AgentDispatcher] Error invoking agent', agentUserId, err);
    await emitSystemMessage(threadId, `Agent ${agentName} error: ${err.message || 'Unknown error'}`);
  }
}

async function emitSystemMessage(threadId: string, content: string): Promise<void> {
  const io = getSocketServer();
  const systemUser = await prisma.user.findFirst({ where: { type: 'SYSTEM' } });
  if (!systemUser) {
    console.error('[AgentDispatcher] No SYSTEM user found');
    return;
  }

  const message = await prisma.message.create({
    data: {
      threadId,
      senderId: systemUser.id,
      content,
      type: 'SYSTEM',
    },
    include: { sender: true },
  });

  const messageDto: MessageDTO = {
    id: message.id,
    threadId: message.threadId,
    senderId: message.senderId,
    sender: {
      id: message.sender.id,
      username: message.sender.username,
      nickname: message.sender.nickname,
      type: message.sender.type as any,
      status: message.sender.status as any,
      createdAt: message.sender.createdAt.toISOString(),
    },
    type: message.type as any,
    content: message.content,
    mentions: message.mentions ? JSON.parse(message.mentions) : [],
    createdAt: message.createdAt.toISOString(),
  };

  io?.to(`thread:${threadId}`).emit('message:new', messageDto);
}
