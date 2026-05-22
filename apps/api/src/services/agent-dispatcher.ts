import { createHash, randomUUID } from 'crypto';
import {
  AgentInvocationOrigin,
  AgentInvocationState,
  type AgentInvocationDTO,
  type AgentHandoffDigest,
  type CollaborationTaskMetadata,
  type HandoffArtifactReference,
  type MessageDTO,
  type SkillDTO,
} from '@agent-im/shared';
import { prisma } from '../prisma';
import { agentRegistry } from './agent-registry';
import { createAuditLog } from './audit-log';
import { agentRuntimeRegistry } from './agent-runtime';
import { buildInvocationDto, buildMessageDto, createSystemMessage } from './chat-messages';
import { listArtifactsForMessages, syncArtifactsForMessage } from './artifacts';
import { notifyInvocationFinalized } from './invocation-observer';
import { findWorkspaceContextForInvocation } from './run-workspace';
import {
  findInvocationById,
  findInvocationByIdempotencyKey,
  insertInvocationRow,
  listInvocationsBySourceMessage,
  type InvocationRow,
  updateInvocationRow,
} from './invocation-repo';
import { findMessageIdByRequestKey, getMessageWithSenderById, insertMessageWithRequestKey } from './message-repo';
import { getSocketServer, type SocketServerEmitter } from '../websocket';

function getInvocationTimeoutMs() {
  return Number(process.env.AGENT_INVOCATION_TIMEOUT_MS || 60000);
}

export interface DispatchContext {
  threadId: string;
  senderId: string;
  sourceMessageId: string;
  collaborationId?: string | null;
  content: string;
  mentions: string[];
  origin: AgentInvocationOrigin;
}

export interface DispatchResult {
  dispatchedAgentIds: string[];
  invocationIds: string[];
  skippedAgents: Array<{
    agentUserId: string;
    reason: 'not-agent' | 'not-thread-member' | 'service-not-registered';
  }>;
}

export type DispatchTaskMetadata = CollaborationTaskMetadata;

export interface SendUserMessageInput {
  threadId: string;
  senderId: string;
  content: string;
  explicitMentions?: string[];
  requestKey?: string | null;
  origin: AgentInvocationOrigin.REST | AgentInvocationOrigin.WS;
}

export interface SendUserMessageResult {
  message: MessageDTO;
  parsedMentions: string[];
  requestKey: string;
  dispatch: DispatchResult;
  created: boolean;
}

type InvocationTerminalState =
  | AgentInvocationState.COMPLETED
  | AgentInvocationState.FAILED
  | AgentInvocationState.TIMED_OUT
  | AgentInvocationState.CANCELED;

type RuntimeInvocationState = {
  controller: AbortController;
  timeout: NodeJS.Timeout | null;
  finalized: boolean;
  placeholderMessageId: string | null;
  endedTyping: boolean;
};

const runtimeInvocations = new Map<string, RuntimeInvocationState>();

function createInvocationIdempotencyKey(sourceMessageId: string, agentUserId: string, parentInvocationId?: string | null) {
  const raw = parentInvocationId ? `${sourceMessageId}:${agentUserId}:${parentInvocationId}` : `${sourceMessageId}:${agentUserId}:root`;
  return createHash('sha256').update(raw).digest('hex');
}

function createProviderSessionId(input: { threadId: string; agentUserId: string; sourceMessageId: string; invocationId: string }) {
  const digest = createHash('sha256')
    .update(`${input.threadId}:${input.agentUserId}:${input.sourceMessageId}:${input.invocationId}`)
    .digest('hex')
    .slice(0, 24);
  return `ps_${digest}`;
}

function isTerminalState(state: string): state is InvocationTerminalState {
  return [
    AgentInvocationState.COMPLETED,
    AgentInvocationState.FAILED,
    AgentInvocationState.TIMED_OUT,
    AgentInvocationState.CANCELED,
  ].includes(state as InvocationTerminalState);
}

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

function summarizeText(content: string, maxLength = 320): string {
  const normalized = content.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1)}…`;
}

function uniqueStrings(values: Array<string | null | undefined>): string[] {
  return Array.from(new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value))));
}

function buildMessageArtifactRefs(messages: MessageDTO[]): HandoffArtifactReference[] {
  const refs: HandoffArtifactReference[] = [];
  const seen = new Set<string>();

  for (const message of messages) {
    for (const artifact of message.artifacts || []) {
      const key = `${artifact.id}:${artifact.latestVersion.id}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      refs.push({
        artifactId: artifact.id,
        messageId: artifact.messageId,
        kind: artifact.kind,
        title: artifact.title,
        version: artifact.latestVersion.version,
        versionId: artifact.latestVersion.id,
        sourceMessageId: artifact.latestVersion.sourceMessageId,
      });
    }
  }

  return refs;
}

function buildThreadHandoffDigest(input: {
  invocation: InvocationRow;
  sourceMessage: NonNullable<Awaited<ReturnType<typeof getMessageWithSenderById>>>;
  contextMessages: MessageDTO[];
}): AgentHandoffDigest {
  const recentMessages = input.contextMessages.filter((message) => message.id !== input.invocation.sourceMessageId).slice(-8);
  const recentSummary = recentMessages
    .map((message) => `${message.sender.nickname || message.sender.username}: ${summarizeText(message.content, 120)}`)
    .join('\n');
  const directGoal = summarizeText(input.sourceMessage.content, 240);
  const completedConclusions = uniqueStrings(
    recentMessages
      .filter((message) => message.sender.type === 'AGENT' && message.content.trim())
      .slice(-4)
      .map((message) => `${message.sender.nickname || message.sender.username}: ${summarizeText(message.content, 180)}`)
  );
  const artifactRefs = buildMessageArtifactRefs(input.contextMessages).slice(-8);

  return {
    summary: recentSummary ? `前序上下文：\n${recentSummary}` : `当前任务：${directGoal}`,
    taskGoal: directGoal,
    completedConclusions,
    openQuestions: [],
    artifactRefs,
    roleConstraints: [],
    sourceMessageId: input.invocation.sourceMessageId,
    invocationId: input.invocation.id,
    providerSessionId: input.invocation.providerSessionId,
    parentInvocationId: input.invocation.parentInvocationId,
    rootInvocationId: input.invocation.rootInvocationId,
    collaborationId: input.invocation.collaborationId,
    triggerUserId: input.invocation.triggerUserId,
    generatedAt: new Date().toISOString(),
  };
}

function emitInvocationUpdate(io: SocketServerEmitter | null, invocation: AgentInvocationDTO) {
  io?.to(`thread:${invocation.threadId}`).emit('invocation:update', { invocation });
}

function emitTyping(io: SocketServerEmitter | null, threadId: string, invocationId: string, agentId: string, agentName: string, active: boolean) {
  io?.to(`thread:${threadId}`).emit('agent:typing', {
    invocationId,
    agentId,
    agentName,
    threadId,
    active,
  });
}

async function emitSystemMessageToThread(threadId: string, content: string) {
  const io = getSocketServer();
  const { dto } = await createSystemMessage(threadId, content);
  io?.to(`thread:${threadId}`).emit('message:new', dto);
  return dto;
}

async function findInvocation(invocationId: string) {
  return findInvocationById(invocationId);
}

async function fetchThreadMessageContext(threadId: string): Promise<MessageDTO[]> {
  const recentMessages = await prisma.message.findMany({
    where: { threadId },
    orderBy: { createdAt: 'desc' },
    take: 20,
    include: { sender: true },
  });
  const artifactMap = await listArtifactsForMessages(recentMessages.map((message) => message.id));

  return recentMessages.reverse().map((message) => buildMessageDto({ ...message, artifacts: artifactMap[message.id] || [] }));
}

async function fetchAgentSkills(agentUserId: string): Promise<SkillDTO[]> {
  const agentSkills = await prisma.agentSkill.findMany({
    where: { agentId: agentUserId },
    include: { skill: true },
  });

  return agentSkills.map(({ skill }) => ({
    id: skill.id,
    name: skill.name,
    description: skill.description,
    handler: skill.handler,
    createdAt: skill.createdAt.toISOString(),
  }));
}

async function resolveDefaultPmTarget(threadId: string): Promise<string | null> {
  const pmAgent = await prisma.user.findFirst({
    where: {
      type: 'AGENT',
      memberships: {
        some: {
          threadId,
        },
      },
      agentConfig: {
        is: {
          role: 'PM',
        },
      },
    },
    select: { id: true },
  });

  return pmAgent?.id ?? null;
}

async function ensureInvocationPlaceholder(invocationId: string, threadId: string, agentUserId: string) {
  const invocation = await findInvocationById(invocationId);
  if (!invocation) {
    throw new Error(`Invocation ${invocationId} not found`);
  }

  if (invocation.placeholderMessageId) {
    const existing = await getMessageWithSenderById(invocation.placeholderMessageId);
    if (existing) {
      return {
        invocation,
        placeholder: existing,
        dto: buildMessageDto(existing),
      };
    }
  }

  const placeholderId = randomUUID();
  await insertMessageWithRequestKey({
    id: placeholderId,
    threadId,
    senderId: agentUserId,
    content: '',
    mentions: null,
    type: 'TEXT',
    requestKey: `agent-placeholder:${invocationId}`,
  });
  const placeholder = await getMessageWithSenderById(placeholderId);
  if (!placeholder) {
    throw new Error(`Placeholder ${placeholderId} not found`);
  }

  await updateInvocationRow(invocationId, { placeholderMessageId: placeholder.id });
  const updatedInvocation = await findInvocationById(invocationId);
  if (!updatedInvocation) {
    throw new Error(`Invocation ${invocationId} not found after placeholder update`);
  }

  return {
    invocation: updatedInvocation,
    placeholder,
    dto: buildMessageDto(placeholder),
  };
}

async function markInvocationState(
  invocationId: string,
  state: AgentInvocationState,
  options?: {
    canceledById?: string | null;
    errorMessage?: string | null;
    errorMessageId?: string | null;
    startedAt?: Date | null;
    finishedAt?: Date | null;
  }
) {
  await updateInvocationRow(invocationId, {
    state,
    canceledById: options?.canceledById,
    errorMessage: options?.errorMessage,
    errorMessageId: options?.errorMessageId,
    startedAt: options?.startedAt,
    finishedAt: options?.finishedAt,
  });
  const invocation = await findInvocationById(invocationId);
  if (!invocation) {
    throw new Error(`Invocation ${invocationId} not found after update`);
  }
  return buildInvocationDto(invocation);
}

async function finalizeInvocation(
  invocationId: string,
  state: InvocationTerminalState,
  options?: {
    canceledById?: string | null;
    errorMessage?: string | null;
    emitSystemError?: boolean;
  }
) {
  const finalizedAt = Date.now();
  const io = getSocketServer();
  const runtime = runtimeInvocations.get(invocationId);
  if (runtime?.finalized) {
    const existing = await findInvocation(invocationId);
    return existing ? buildInvocationDto(existing) : null;
  }
  if (runtime) {
    runtime.finalized = true;
    if (runtime.timeout) {
      clearTimeout(runtime.timeout);
      runtime.timeout = null;
    }
  }

  const invocation = await findInvocation(invocationId);
  if (!invocation) {
    runtimeInvocations.delete(invocationId);
    return null;
  }

  const agentUser = await prisma.user.findUnique({
    where: { id: invocation.agentUserId },
    select: { username: true, nickname: true },
  });
  const agentName = agentUser?.nickname || agentUser?.username || invocation.agentUserId;

  let errorMessageId: string | null = invocation.errorMessageId;
  if (options?.emitSystemError && options.errorMessage) {
    const systemMessage = await emitSystemMessageToThread(invocation.threadId, options.errorMessage);
    errorMessageId = systemMessage.id;
  }

  if (state === AgentInvocationState.COMPLETED && invocation.placeholderMessageId) {
    const updatedMessage = await prisma.message.findUnique({
      where: { id: invocation.placeholderMessageId },
      include: { sender: true },
    });
    if (updatedMessage) {
      const artifacts = await syncArtifactsForMessage({
        threadId: invocation.threadId,
        messageId: updatedMessage.id,
        createdById: invocation.agentUserId,
        content: updatedMessage.content,
      });
      io?.to(`thread:${invocation.threadId}`).emit('message:new', buildMessageDto({ ...updatedMessage, artifacts }));
    }
  } else if (invocation.placeholderMessageId) {
    const placeholder = await prisma.message.findUnique({
      where: { id: invocation.placeholderMessageId },
    });
    if (placeholder) {
      await prisma.message.delete({ where: { id: placeholder.id } });
    }
  }

  await updateInvocationRow(invocationId, {
    state,
    canceledById: options?.canceledById ?? invocation.canceledById,
    errorMessage: options?.errorMessage ?? invocation.errorMessage,
    errorMessageId,
    finishedAt: new Date(),
  });
  const updated = await findInvocationById(invocationId);
  if (!updated) {
    throw new Error(`Invocation ${invocationId} not found after finalize`);
  }

  const startedAt = updated.startedAt ?? updated.createdAt;
  agentRuntimeRegistry.recordDispatchDuration(Math.max(0, finalizedAt - startedAt.getTime()));
  if (state === AgentInvocationState.TIMED_OUT) {
    agentRuntimeRegistry.recordTimeout();
  } else if (state === AgentInvocationState.CANCELED) {
    agentRuntimeRegistry.recordCancel();
  } else if (state === AgentInvocationState.FAILED) {
    agentRuntimeRegistry.recordFailure();
  }

  if (runtime && !runtime.endedTyping) {
    emitTyping(io, updated.threadId, updated.id, updated.agentUserId, agentName, false);
    runtime.endedTyping = true;
  }

  runtimeInvocations.delete(invocationId);
  const dto = buildInvocationDto(updated);
  emitInvocationUpdate(io, dto);
  void notifyInvocationFinalized(dto);
  return dto;
}

export async function createInvocationRecord(input: {
  threadId: string;
  agentUserId: string;
  sourceMessageId: string;
  collaborationId?: string | null;
  triggerUserId: string;
  parentInvocationId?: string | null;
  depth: number;
  origin: AgentInvocationOrigin;
}) {
  const idempotencySeed = input.collaborationId
    ? `${input.collaborationId}:${input.sourceMessageId}`
    : input.sourceMessageId;
  const idempotencyKey = createInvocationIdempotencyKey(idempotencySeed, input.agentUserId, input.parentInvocationId);
  const invocationId = randomUUID();
  const rootInvocationId = input.parentInvocationId
    ? (await findInvocationById(input.parentInvocationId))?.rootInvocationId || input.parentInvocationId
    : invocationId;

  const existing = await findInvocationByIdempotencyKey(idempotencyKey);
  if (existing) {
    return { invocation: existing, isNew: false };
  }

  const createdAt = new Date();
  const created: InvocationRow = {
    id: invocationId,
    threadId: input.threadId,
    agentUserId: input.agentUserId,
    sourceMessageId: input.sourceMessageId,
    providerSessionId: createProviderSessionId({
      threadId: input.threadId,
      agentUserId: input.agentUserId,
      sourceMessageId: input.sourceMessageId,
      invocationId,
    }),
    collaborationId: input.collaborationId ?? null,
    parentInvocationId: input.parentInvocationId ?? null,
    rootInvocationId,
    depth: input.depth,
    origin: input.origin,
    state: AgentInvocationState.PENDING,
    placeholderMessageId: null,
    errorMessageId: null,
    triggerUserId: input.triggerUserId,
    canceledById: null,
    idempotencyKey,
    errorMessage: null,
    handoffDigest: null,
    resultDigest: null,
    createdAt,
    startedAt: null,
    finishedAt: null,
  };
  await insertInvocationRow(created);

  return { invocation: created, isNew: true };
}

type InvocationContext = {
  invocation: InvocationRow;
  agentUser: { id: string; username: string; nickname: string | null };
  sourceMessage: NonNullable<Awaited<ReturnType<typeof getMessageWithSenderById>>>;
  thread: NonNullable<
    Awaited<
      ReturnType<
        typeof prisma.thread.findUnique<{
          where: { id: string };
          include: { members: { include: { user: true } } };
        }>
      >
    >
  >;
};

type PmHandoff = { targetAgentId: string; message: string };

function stripMentionSyntax(content: string): string {
  return content.replace(/@[a-zA-Z0-9_\-\u4e00-\u9fa5]+/g, '').replace(/\s+/g, ' ').trim();
}

function looksLikeWorkRequest(content: string): boolean {
  const normalized = content.toLowerCase();
  return [
    '做',
    '开发',
    '实现',
    '网页',
    '网页版',
    '需求',
    'prd',
    'spec',
    '安排',
    '项目',
    'build',
    'create',
    'implement',
    'feature',
    'app',
  ].some((keyword) => normalized.includes(keyword));
}

function roleAssignment(role: string): string {
  switch (role) {
    case 'ARCHITECT':
      return '输出技术 spec：系统拆分、状态/数据模型、接口契约、关键流程、风险和实现边界。';
    case 'DEV':
      return '负责实现 spec：前端页面/交互、必要后端接口、状态管理和集成细节；如果范围过大先给文件级实施计划。';
    case 'QA':
      return '输出测试 spec：核心验收标准、功能用例、边界条件、回归点和自动化测试建议。';
    case 'DESIGNER':
      return '输出设计 spec：页面布局、交互状态、视觉层级、组件规范和可用性注意事项。';
    default:
      return '基于你的角色输出可执行 spec，并明确交付物、风险和下一步。';
  }
}

async function buildPmOrchestrationPlan(input: {
  invocation: InvocationRow;
  sourceMessage: NonNullable<Awaited<ReturnType<typeof getMessageWithSenderById>>>;
  availableAgents: string[];
}): Promise<{ plan: string; handoffs: PmHandoff[] } | null> {
  if (input.invocation.depth >= 1 || input.invocation.origin === AgentInvocationOrigin.COLLABORATION) {
    return null;
  }

  const pmConfig = await prisma.agentConfig.findUnique({ where: { userId: input.invocation.agentUserId } });
  if (pmConfig?.role !== 'PM') {
    return null;
  }

  const request = stripMentionSyntax(input.sourceMessage.content);
  if (!looksLikeWorkRequest(request)) {
    return null;
  }

  const targetAgents = await prisma.user.findMany({
    where: {
      id: { in: input.availableAgents.filter((agentId) => agentId !== input.invocation.agentUserId) },
      type: 'AGENT',
    },
    include: { agentConfig: true },
    orderBy: { createdAt: 'asc' },
  });

  const eligibleAgents = targetAgents.filter((agent) => agent.agentConfig);
  if (eligibleAgents.length === 0) {
    return null;
  }

  const title = request || '未命名需求';
  const assignments = eligibleAgents.map((agent) => {
    const role = agent.agentConfig!.role;
    const name = agent.nickname || agent.username;
    return {
      agent,
      role,
      name,
      task: roleAssignment(role),
    };
  });

  const plan = [
    '',
    '',
    '---',
    '### PM 编排计划',
    '#### PRD 草案',
    `- 需求：${title}`,
    '- 目标：交付一个可用、可验收的网页版功能，而不是只停留在口头建议。',
    '- 用户故事：用户可以打开网页完成核心流程，并获得清晰的状态反馈。',
    '- 验收标准：核心功能可操作、状态可见、异常路径有反馈、主要交互在桌面浏览器可用。',
    '',
    '#### 任务拆分',
    ...assignments.map(({ agent, role, name, task }) => `- @${agent.username} (${name}, ${role})：${task}`),
    '',
    '我已按当前群内真实智能体发起子任务，请各角色直接给出自己的 spec/实现计划。',
  ].join('\n');

  return {
    plan,
    handoffs: assignments.map(({ agent, role, task }) => ({
      targetAgentId: agent.id,
      message: `PM 子任务：围绕「${title}」，请作为 ${role} ${task}`,
    })),
  };
}

async function loadInvocationContext(invocationId: string): Promise<InvocationContext> {
  const invocation = await findInvocationById(invocationId);
  if (!invocation) {
    throw new Error(`Invocation ${invocationId} not found`);
  }

  const [agentUser, sourceMessage, thread] = await Promise.all([
    prisma.user.findUnique({
      where: { id: invocation.agentUserId },
      select: { id: true, username: true, nickname: true },
    }),
    getMessageWithSenderById(invocation.sourceMessageId),
    prisma.thread.findUnique({
      where: { id: invocation.threadId },
      include: { members: { include: { user: true } } },
    }),
  ]);

  if (!agentUser || !sourceMessage || !thread) {
    throw new Error(`Invocation ${invocationId} context is incomplete`);
  }

  return {
    invocation,
    agentUser,
    sourceMessage,
    thread,
  };
}

export async function dispatchSingleInvocation(invocationId: string) {
  const io = getSocketServer();
  const { invocation, agentUser, sourceMessage, thread } = await loadInvocationContext(invocationId);

  if (isTerminalState(invocation.state)) {
    emitInvocationUpdate(io, buildInvocationDto(invocation));
    return buildInvocationDto(invocation);
  }

  const agent = agentRegistry.get(invocation.agentUserId);
  if (!agent) {
    return finalizeInvocation(invocationId, AgentInvocationState.FAILED, {
      errorMessage: `Agent ${agentUser.nickname || agentUser.username} is not available.`,
      emitSystemError: true,
    });
  }

  const availableAgents = thread.members
    .filter((member: NonNullable<typeof thread>['members'][number]) => member.user.type === 'AGENT')
    .map((member: NonNullable<typeof thread>['members'][number]) => member.userId);
  const contextMessages = await fetchThreadMessageContext(invocation.threadId);
  const handoffDigest =
    parseJsonObject<AgentHandoffDigest>(invocation.handoffDigest) ||
    buildThreadHandoffDigest({
      invocation,
      sourceMessage,
      contextMessages,
    });
  const skills = await fetchAgentSkills(invocation.agentUserId);
  const workspaceContext = await findWorkspaceContextForInvocation({
    collaborationId: invocation.collaborationId,
    agentUserId: invocation.agentUserId,
  });
  const { placeholder, dto: placeholderDto } = await ensureInvocationPlaceholder(
    invocation.id,
    invocation.threadId,
    invocation.agentUserId
  );

  io?.to(`thread:${invocation.threadId}`).emit('message:new', placeholderDto);

  const controller = new AbortController();
  const runtime: RuntimeInvocationState = {
    controller,
    timeout: null,
    finalized: false,
    placeholderMessageId: placeholder.id,
    endedTyping: false,
  };
  runtimeInvocations.set(invocation.id, runtime);

  const runningDto = await markInvocationState(invocation.id, AgentInvocationState.RUNNING, {
    startedAt: invocation.startedAt ?? new Date(),
  });
  emitInvocationUpdate(io, runningDto);

  emitTyping(
    io,
    invocation.threadId,
    invocation.id,
    invocation.agentUserId,
    agentUser.nickname || agentUser.username,
    true
  );

  runtime.timeout = setTimeout(() => {
    runtime.controller.abort('timeout');
    void finalizeInvocation(invocation.id, AgentInvocationState.TIMED_OUT, {
      errorMessage: `Agent ${agentUser.nickname || agentUser.username} timed out.`,
      emitSystemError: true,
    });
  }, getInvocationTimeoutMs());

  const a2aHandoffs: Array<{ targetAgentId: string; message: string }> = [];
  const chunks: string[] = [];

  try {
    for await (const msg of agent.invoke({
      threadId: invocation.threadId,
      messages: contextMessages,
      mentionedBy: invocation.triggerUserId || sourceMessage.senderId,
      availableAgents,
      invocationId: invocation.id,
      sourceMessageId: invocation.sourceMessageId,
      providerSessionId: invocation.providerSessionId ?? undefined,
      depth: invocation.depth,
      skills,
      handoffDigest,
      workspace: workspaceContext,
      abortSignal: controller.signal,
    })) {
      if (controller.signal.aborted) {
        break;
      }

      switch (msg.type) {
        case 'text':
          chunks.push(msg.content);
          await prisma.message.update({
            where: { id: placeholder.id },
            data: { content: chunks.join('') },
          });
          io?.to(`thread:${invocation.threadId}`).emit('message:stream', {
            invocationId: invocation.id,
            messageId: placeholder.id,
            threadId: invocation.threadId,
            agentId: invocation.agentUserId,
            chunk: msg.content,
          });
          break;
        case 'a2a_handoff':
          a2aHandoffs.push({ targetAgentId: msg.targetAgentId, message: msg.message });
          break;
        case 'error':
          throw new Error(msg.message);
        default:
          break;
      }
    }

    if (controller.signal.aborted) {
      const latest = await findInvocation(invocation.id);
      if (!latest || latest.state !== AgentInvocationState.RUNNING) {
        return latest ? buildInvocationDto(latest) : null;
      }
      return finalizeInvocation(invocation.id, AgentInvocationState.CANCELED, {
        errorMessage: 'Invocation canceled',
      });
    }

    const orchestration =
      a2aHandoffs.length === 0
        ? await buildPmOrchestrationPlan({
            invocation,
            sourceMessage,
            availableAgents,
          })
        : null;
    if (orchestration) {
      chunks.splice(0, chunks.length, orchestration.plan);
      a2aHandoffs.push(...orchestration.handoffs);
      io?.to(`thread:${invocation.threadId}`).emit('message:stream', {
        invocationId: invocation.id,
        messageId: placeholder.id,
        threadId: invocation.threadId,
        agentId: invocation.agentUserId,
        chunk: orchestration.plan,
        mode: 'replace',
      });
    }

    await prisma.message.update({
      where: { id: placeholder.id },
      data: { content: chunks.join('') || '(no response)' },
    });

    const completed = await finalizeInvocation(invocation.id, AgentInvocationState.COMPLETED);

    if (completed && invocation.depth < 1 && invocation.origin !== AgentInvocationOrigin.COLLABORATION && a2aHandoffs.length > 0) {
      const agentConfig = await prisma.agentConfig.findUnique({ where: { userId: invocation.agentUserId } });
      const strategy = orchestration
        ? 'parallel'
        : (agentConfig?.parameters ? JSON.parse(agentConfig.parameters)?.a2aStrategy : null) || 'serial';
      const handoffs =
        strategy === 'parallel'
          ? orchestration
            ? a2aHandoffs
            : availableAgents
                .filter((agentId: string) => agentId !== invocation.agentUserId)
                .map((targetAgentId: string) => ({
                  targetAgentId,
                  message: a2aHandoffs[0]?.message || '',
                }))
          : [a2aHandoffs[0]];

      for (const handoff of handoffs.filter(Boolean) as Array<{ targetAgentId: string; message: string }>) {
        io?.to(`thread:${invocation.threadId}`).emit('agent:a2a', {
          fromAgentId: invocation.agentUserId,
          toAgentId: handoff.targetAgentId,
          threadId: invocation.threadId,
          content: handoff.message,
        });

        const targetUser = await prisma.user.findUnique({ where: { id: handoff.targetAgentId } });
        if (!targetUser || targetUser.type !== 'AGENT') {
          continue;
        }

        const membership = await prisma.threadMember.findUnique({
          where: { threadId_userId: { threadId: invocation.threadId, userId: handoff.targetAgentId } },
        });
        if (!membership) {
          continue;
        }

        const { invocation: childInvocation, isNew } = await createInvocationRecord({
          threadId: invocation.threadId,
          agentUserId: handoff.targetAgentId,
          sourceMessageId: placeholder.id,
          collaborationId: invocation.collaborationId,
          triggerUserId: invocation.agentUserId,
          parentInvocationId: invocation.id,
          depth: invocation.depth + 1,
          origin: AgentInvocationOrigin.A2A,
        });

        emitInvocationUpdate(io, buildInvocationDto(childInvocation));
        if (isNew) {
          void dispatchSingleInvocation(childInvocation.id);
        }
      }
    }

    return completed;
  } catch (error: any) {
    if (controller.signal.aborted && error?.name === 'AbortError') {
      return finalizeInvocation(invocation.id, AgentInvocationState.CANCELED, {
        errorMessage: 'Invocation canceled',
      });
    }

    return finalizeInvocation(invocation.id, AgentInvocationState.FAILED, {
      errorMessage: `Agent ${agentUser.nickname || agentUser.username} error: ${error?.message || 'Unknown error'}`,
      emitSystemError: true,
    });
  }
}

export async function cancelInvocation(invocationId: string, canceledById: string) {
  const invocation = await findInvocation(invocationId);
  if (!invocation) {
    return { ok: false as const, statusCode: 404, error: 'Invocation not found' };
  }

  if (isTerminalState(invocation.state)) {
    return { ok: true as const, invocation: buildInvocationDto(invocation) };
  }

  const runtime = runtimeInvocations.get(invocationId);
  if (runtime) {
    runtime.controller.abort('canceled');
  }

  const dto = await finalizeInvocation(invocationId, AgentInvocationState.CANCELED, {
    canceledById,
    errorMessage: 'Invocation canceled',
  });

  return {
    ok: true as const,
    invocation: dto,
  };
}

export async function getInvocation(invocationId: string) {
  const invocation = await findInvocation(invocationId);
  return invocation ? buildInvocationDto(invocation) : null;
}

export async function sendUserMessage(input: SendUserMessageInput): Promise<SendUserMessageResult> {
  const requestKey = input.requestKey?.trim() || randomUUID();

  const existingMessageId = await findMessageIdByRequestKey(input.threadId, input.senderId, requestKey);
  const existingMessage = existingMessageId ? await getMessageWithSenderById(existingMessageId) : null;

  let messageRecord = existingMessage;
  let created = false;
  if (!messageRecord) {
    const mentions = await parseMentions(input.content, input.explicitMentions || []);
    const messageId = randomUUID();
    await insertMessageWithRequestKey({
      id: messageId,
      threadId: input.threadId,
      senderId: input.senderId,
      content: input.content,
      mentions: mentions.length > 0 ? JSON.stringify(mentions) : null,
      requestKey,
      type: 'TEXT',
    });
    messageRecord = await getMessageWithSenderById(messageId);

    await prisma.thread.update({
      where: { id: input.threadId },
      data: { updatedAt: new Date() },
    });
    created = true;
  }

  if (!messageRecord) {
    throw new Error('Message creation failed');
  }

  const parsedMentions = messageRecord.mentions ? JSON.parse(messageRecord.mentions) : [];
  const existingInvocations = await listInvocationsBySourceMessage(messageRecord.id);

  const dispatch =
    existingInvocations.length > 0
      ? {
          dispatchedAgentIds: [],
          invocationIds: existingInvocations.map((item: { id: string }) => item.id),
          skippedAgents: [],
        }
      : await dispatchAgents({
          threadId: input.threadId,
          senderId: input.senderId,
          sourceMessageId: messageRecord.id,
          content: messageRecord.content,
          mentions: parsedMentions,
          origin: input.origin,
        });

  return {
    message: buildMessageDto(messageRecord),
    parsedMentions,
    requestKey,
    dispatch,
    created,
  };
}

export async function dispatchAgents(context: DispatchContext): Promise<DispatchResult> {
  const { threadId, senderId, sourceMessageId, mentions, origin } = context;
  const io = getSocketServer();
  const defaultPmTarget = mentions.length > 0 ? null : await resolveDefaultPmTarget(threadId);
  const targetMentions = mentions.length > 0 ? mentions : defaultPmTarget ? [defaultPmTarget] : [];
  const result: DispatchResult = {
    dispatchedAgentIds: [],
    invocationIds: [],
    skippedAgents: [],
  };

  if (!targetMentions || targetMentions.length === 0) {
    return result;
  }

  const thread = await prisma.thread.findUnique({
    where: { id: threadId },
    include: { members: { include: { user: true } } },
  });

  if (!thread) {
    return result;
  }

  const memberIds = new Set(thread.members.map((member) => member.userId));

  for (const agentUserId of targetMentions) {
    const agentUser = await prisma.user.findUnique({ where: { id: agentUserId } });
    if (!agentUser || agentUser.type !== 'AGENT') {
      result.skippedAgents.push({ agentUserId, reason: 'not-agent' });
      continue;
    }

    if (!memberIds.has(agentUserId)) {
      result.skippedAgents.push({ agentUserId, reason: 'not-thread-member' });
      await emitSystemMessageToThread(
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
      await emitSystemMessageToThread(threadId, `Agent ${agentUser.nickname || agentUser.username} is not available.`);
      continue;
    }

    const { invocation, isNew } = await createInvocationRecord({
      threadId,
      agentUserId,
      sourceMessageId,
      triggerUserId: senderId,
      depth: 0,
      origin,
    });

    result.dispatchedAgentIds.push(agentUserId);
    result.invocationIds.push(invocation.id);
    emitInvocationUpdate(io, buildInvocationDto(invocation));

    if (isNew && !isTerminalState(invocation.state)) {
      void dispatchSingleInvocation(invocation.id);
    }
  }

  return result;
}

export async function parseMentions(content: string, explicitMentions: string[] = []): Promise<string[]> {
  const mentionSet = new Set<string>(explicitMentions || []);
  const mentionRegex = /@([a-zA-Z0-9_\-\u4e00-\u9fa5]+)/g;
  const usernames: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = mentionRegex.exec(content)) !== null) {
    usernames.push(match[1]);
  }

  if (usernames.length > 0) {
    const users = await prisma.user.findMany({
      where: { username: { in: usernames } },
      select: { id: true },
    });
    for (const user of users) {
      mentionSet.add(user.id);
    }
  }

  return Array.from(mentionSet);
}
