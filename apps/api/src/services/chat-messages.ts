import {
  AgentInvocationDTO,
  AgentInvocationOrigin,
  AgentInvocationState,
  MessageDTO,
  type AgentHandoffDigest,
  type AgentResultDigest,
} from '@agent-im/shared';
import { prisma } from '../prisma';
import { type ArtifactSummaryDTO } from '@agent-im/shared';

function parseJsonObject<T>(value: string | null | undefined): T | null {
  if (!value) {
    return null;
  }

  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as T) : null;
  } catch {
    return null;
  }
}

export function buildMessageDto(message: {
  id: string;
  threadId: string;
  senderId: string;
  type: string;
  content: string;
  mentions: string | null;
  createdAt: Date;
  sender: {
    id: string;
    username: string;
    nickname: string | null;
    type: string;
    status: string;
    createdAt: Date;
  };
  artifacts?: ArtifactSummaryDTO[];
}): MessageDTO {
  return {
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
    artifacts: message.artifacts || [],
    createdAt: message.createdAt.toISOString(),
  };
}

export function buildInvocationDto(invocation: {
  id: string;
  threadId: string;
  agentUserId: string;
  sourceMessageId: string;
  providerSessionId: string | null;
  collaborationId: string | null;
  parentInvocationId: string | null;
  rootInvocationId: string;
  depth: number;
  origin: string;
  state: string;
  placeholderMessageId: string | null;
  errorMessageId: string | null;
  triggerUserId: string | null;
  canceledById: string | null;
  errorMessage: string | null;
  handoffDigest?: string | null;
  resultDigest?: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}): AgentInvocationDTO {
  return {
    id: invocation.id,
    threadId: invocation.threadId,
    agentUserId: invocation.agentUserId,
    sourceMessageId: invocation.sourceMessageId,
    providerSessionId: invocation.providerSessionId,
    collaborationId: invocation.collaborationId,
    parentInvocationId: invocation.parentInvocationId,
    rootInvocationId: invocation.rootInvocationId,
    depth: invocation.depth,
    origin: invocation.origin as AgentInvocationOrigin,
    state: invocation.state as AgentInvocationState,
    placeholderMessageId: invocation.placeholderMessageId,
    errorMessageId: invocation.errorMessageId,
    triggerUserId: invocation.triggerUserId,
    canceledById: invocation.canceledById,
    errorMessage: invocation.errorMessage,
    handoffDigest: parseJsonObject<AgentHandoffDigest>(invocation.handoffDigest),
    resultDigest: parseJsonObject<AgentResultDigest>(invocation.resultDigest),
    createdAt: invocation.createdAt.toISOString(),
    startedAt: invocation.startedAt?.toISOString() ?? null,
    finishedAt: invocation.finishedAt?.toISOString() ?? null,
  };
}

export async function createSystemMessage(threadId: string, content: string) {
  const systemUser = await prisma.user.findFirst({ where: { type: 'SYSTEM' } });
  if (!systemUser) {
    throw new Error('No SYSTEM user found');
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

  return {
    message,
    dto: buildMessageDto(message),
  };
}
