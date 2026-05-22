import { randomUUID } from 'crypto';
import {
  AgentInvocationOrigin,
  AgentInvocationState,
  AgentRole,
  CollaborationConflictState,
  CollaborationConflictType,
  CollaborationParticipantState,
  CollaborationRunState,
  CollaborationTaskPriority,
  CollaborationTriggerType,
  PmLoopTerminationStatus,
  WorkspaceFileOperation,
  type ThreadDTO,
  type CollaborationRunDTO,
  type CollaborationTriggerType as CollaborationTriggerTypeType,
  type AgentHandoffDigest,
  type AgentResultDigest,
  type AgentWorkspaceContext,
  type PmControlledLoopState,
  type PmFinalReport,
  type PmLoopIterationSnapshot,
  type PmRunBrief,
  type RunWorkspaceDTO,
} from '@agent-im/shared';
import { prisma } from '../prisma';
import { createAuditLog } from './audit-log';
import { createSystemMessage } from './chat-messages';
import {
  createInvocationRecord,
  dispatchSingleInvocation,
  cancelInvocation,
  getInvocation,
  type DispatchTaskMetadata,
} from './agent-dispatcher';
import { registerInvocationFinalizedHandler } from './invocation-observer';
import { getSocketServer } from '../websocket';
import {
  findCollaborationParticipantByInvocationId,
  findCollaborationRunById,
  findCollaborationRunByKey,
  insertCollaborationConflict,
  insertCollaborationParticipant,
  insertCollaborationRun,
  listCollaborationConflictsByRunId,
  listCollaborationParticipantsByRunId,
  listCollaborationRunsByThread,
  updateCollaborationParticipant,
  updateCollaborationRun,
} from './collaboration-repo';
import { findInvocationById, updateInvocationRow } from './invocation-repo';
import {
  buildWorkspaceContext,
  createRunWorkspace,
  exportArtifactVersionToWorkspace,
  getRunWorkspaceByCollaborationId,
  grantWorkspacePermission,
  writeWorkspaceFile,
} from './run-workspace';

type ParticipantWithUser = {
  id: string;
  collaborationId: string;
  targetUserId: string;
  invocationId: string | null;
  role: string | null;
  taskTitle: string | null;
  taskPrompt: string | null;
  priority: string;
  dependsOn: string | null;
  handoffDigest: string | null;
  resultDigest: string | null;
  state: string;
  errorMessage: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  targetUser: {
    id: string;
    username: string;
    nickname: string | null;
    type: string;
    status: string;
    createdAt: Date;
  };
  invocation: ReturnType<typeof normalizeInvocation> | null;
};

type CollaborationRow = {
  id: string;
  threadId: string;
  workroomThreadId: string | null;
  initiatorId: string;
  callbackToId: string;
  question: string;
  context: string | null;
  plan: string | null;
  runBrief: string | null;
  loopState: string | null;
  finalReport: string | null;
  handoffDigest: string | null;
  dispatchStrategy: string;
  triggerType: string;
  searchEvidenceRefs: string | null;
  overrideReason: string | null;
  idempotencyKey: string;
  timeoutMs: number | null;
  state: string;
  errorMessage: string | null;
  canceledById: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  canceledAt: Date | null;
  workroomThread: ThreadDTO | null;
  workspace: RunWorkspaceDTO | null;
  participants: ParticipantWithUser[];
  conflicts: Array<{
    id: string;
    collaborationId: string;
    type: string;
    subjectKey: string;
    participantIds: string;
    details: string | null;
    state: string;
    createdAt: Date;
    resolvedAt: Date | null;
  }>;
};

export interface CollaborationStartInput {
  threadId: string;
  initiatorId: string;
  targets: string[];
  question: string;
  callbackTo: string;
  context?: string;
  triggerType: CollaborationTriggerTypeType;
  searchEvidenceRefs?: string[];
  overrideReason?: string;
  idempotencyKey?: string;
  timeoutMs?: number;
  taskMetadata?: Record<string, DispatchTaskMetadata>;
  loopPolicy?: PmLoopPolicyInput;
}

export interface CollaborationStartResult {
  collaboration: CollaborationRunDTO;
  created: boolean;
}

const collaborationTimeouts = new Map<string, NodeJS.Timeout>();

const TERMINAL_RUN_STATES = [
  CollaborationRunState.CANCELED,
  CollaborationRunState.TIMED_OUT,
  CollaborationRunState.COMPLETED,
  CollaborationRunState.FAILED,
  CollaborationRunState.PARTIAL,
  CollaborationRunState.CONFLICTED,
];

const TERMINAL_PARTICIPANT_STATES = [
  CollaborationParticipantState.COMPLETED,
  CollaborationParticipantState.FAILED,
  CollaborationParticipantState.CANCELED,
  CollaborationParticipantState.TIMED_OUT,
  CollaborationParticipantState.SKIPPED,
];

type AgentRoleConfig = {
  role: string | null;
  username: string;
  nickname: string | null;
};

type PlannedCollaborationTask = {
  targetAgentId: string;
  role: string | null;
  taskTitle: string;
  taskPrompt: string;
  priority: CollaborationTaskPriority;
  dependsOn: string[];
};

type AgentOutputSummary = {
  summary: string;
  completedConclusions: string[];
  openQuestions: string[];
};

type PmLoopPolicyInput = {
  maxIterations?: number;
  maxDurationMs?: number;
  noProgressLimit?: number;
  humanGateRequired?: boolean;
  humanGateReason?: string;
};

const DEFAULT_PM_LOOP_POLICY = {
  maxIterations: 24,
  maxDurationMs: 10 * 60 * 1000,
  noProgressLimit: 4,
};

const PM_LOOP_HISTORY_LIMIT = 40;

function createCollaborationError(message: string, statusCode = 400, code = 'BAD_REQUEST') {
  const error = new Error(message) as Error & { statusCode?: number; code?: string };
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function normalizeSearchEvidenceRefs(value?: string[]): string[] {
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

function requireEvidenceOverride(triggerType: CollaborationTriggerTypeType, searchEvidenceRefs: string[], overrideReason?: string) {
  if (
    [CollaborationTriggerType.HIGH_IMPACT, CollaborationTriggerType.CROSS_DOMAIN, CollaborationTriggerType.UNCERTAIN, CollaborationTriggerType.INFO_GAP].includes(
      triggerType as CollaborationTriggerType
    ) &&
    searchEvidenceRefs.length === 0 &&
    !overrideReason
  ) {
    throw createCollaborationError('searchEvidenceRefs or overrideReason is required for this triggerType', 400, 'MISSING_EVIDENCE');
  }
}

function parseJsonArray(value: string | null | undefined): string[] {
  if (!value) {
    return [];
  }

  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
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

function serializeThread(thread: {
  id: string;
  type: string;
  name: string | null;
  createdAt: Date;
  updatedAt: Date;
  members: Array<{
    id: string;
    threadId: string;
    userId: string;
    joinedAt: Date;
    user: {
      id: string;
      username: string;
      nickname: string | null;
      type: string;
      status: string;
      createdAt: Date;
    };
  }>;
}): ThreadDTO {
  return {
    id: thread.id,
    type: thread.type as any,
    name: thread.name,
    parentThreadId: null,
    collaborationId: null,
    createdAt: thread.createdAt.toISOString(),
    updatedAt: thread.updatedAt.toISOString(),
    members: thread.members.map((member) => ({
      id: member.id,
      threadId: member.threadId,
      userId: member.userId,
      user: {
        id: member.user.id,
        username: member.user.username,
        nickname: member.user.nickname,
        type: member.user.type as any,
        status: member.user.status as any,
        createdAt: member.user.createdAt.toISOString(),
      },
      joinedAt: member.joinedAt.toISOString(),
    })),
  };
}

async function emitSystemMessage(threadId: string, content: string) {
  const { dto, message } = await createSystemMessage(threadId, content);
  getSocketServer()?.to(`thread:${threadId}`).emit('message:new', dto);
  return { dto, message };
}

function summarizeText(content: string, maxLength = 320): string {
  const normalized = content.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1)}…`;
}

function uniqueStrings(values: Array<string | null | undefined>, limit = 8): string[] {
  return Array.from(new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))).slice(0, limit);
}

function normalizePriority(value: DispatchTaskMetadata['priority'] | undefined, role: string | null): CollaborationTaskPriority {
  if (value && Object.values(CollaborationTaskPriority).includes(value as CollaborationTaskPriority)) {
    return value as CollaborationTaskPriority;
  }
  return priorityForRole(role);
}

function buildTaskMetadata(targetUserId: string, agent: AgentRoleConfig, question: string, explicit?: DispatchTaskMetadata): PlannedCollaborationTask {
  const role = explicit?.role || agent.role || 'AGENT';
  const priority = normalizePriority(explicit?.priority, role);
  const taskTitle = explicit?.taskTitle || `${role} 子任务`;
  const taskPrompt = explicit?.taskPrompt || buildRoleTaskPrompt(role, question);
  return {
    targetAgentId: targetUserId,
    role,
    taskTitle,
    taskPrompt,
    priority,
    dependsOn: explicit?.dependsOn || [],
  };
}

function validateTaskGraph(tasks: PlannedCollaborationTask[]): void {
  const targetIds = new Set(tasks.map((task) => task.targetAgentId));

  for (const task of tasks) {
    const normalizedDependsOn = Array.from(new Set(task.dependsOn.filter(Boolean)));
    if (normalizedDependsOn.includes(task.targetAgentId)) {
      throw createCollaborationError(`Task ${task.targetAgentId} cannot depend on itself`);
    }
    for (const dependency of normalizedDependsOn) {
      if (!targetIds.has(dependency)) {
        throw createCollaborationError(`Task ${task.targetAgentId} depends on unknown target ${dependency}`);
      }
    }
    task.dependsOn = normalizedDependsOn;
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const byTarget = new Map(tasks.map((task) => [task.targetAgentId, task]));
  const visit = (targetId: string) => {
    if (visited.has(targetId)) {
      return;
    }
    if (visiting.has(targetId)) {
      throw createCollaborationError('Task dependency cycle is not allowed');
    }
    visiting.add(targetId);
    for (const dependency of byTarget.get(targetId)?.dependsOn || []) {
      visit(dependency);
    }
    visiting.delete(targetId);
    visited.add(targetId);
  };

  for (const task of tasks) {
    visit(task.targetAgentId);
  }
}

function priorityForRole(role: string | null): CollaborationTaskPriority {
  switch (role) {
    case AgentRole.ARCHITECT:
      return CollaborationTaskPriority.HIGH;
    case AgentRole.DEV:
    case AgentRole.QA:
      return CollaborationTaskPriority.NORMAL;
    case AgentRole.DESIGNER:
      return CollaborationTaskPriority.LOW;
    default:
      return CollaborationTaskPriority.NORMAL;
  }
}

function buildRoleTaskPrompt(role: string | null, question: string): string {
  switch (role) {
    case AgentRole.ARCHITECT:
      return `围绕「${question}」输出架构拆解、关键依赖、数据/接口边界和高风险决策。`;
    case AgentRole.DEV:
      return `围绕「${question}」输出实现方案、文件级计划、关键状态流和需要 PM 协调的依赖。`;
    case AgentRole.QA:
      return `围绕「${question}」输出验收用例、自动化测试建议、失败路径和回归风险。`;
    case AgentRole.DESIGNER:
      return `围绕「${question}」输出界面结构、交互状态、视觉层级和可用性风险。`;
    default:
      return `围绕「${question}」按你的角色输出可执行结论、风险和下一步。`;
  }
}

function buildPlan(question: string, tasks: PlannedCollaborationTask[]): string {
  return [
    '### PM 协同编排',
    `- 需求：${question}`,
    '- 调度策略：fan-out / fan-in 并行调度，按依赖、优先级、超时和取消状态追踪。',
    '- 降级策略：单个子任务失败不会中断其他子任务，PM 汇总为部分成功并保留失败原因。',
    '- 冲突策略：同一 artifact 或 decision 出现多个不一致结论时进入 CONFLICTED，由 PM 后续处理。',
    '',
    '#### 子任务',
    ...tasks.map((task) => {
      const dependsOn = task.dependsOn.length > 0 ? `，依赖：${task.dependsOn.join(', ')}` : '';
      return `- ${task.taskTitle}（${task.role || 'AGENT'}，${task.priority}${dependsOn}）：${task.taskPrompt}`;
    }),
  ].join('\n');
}

function normalizeLoopPolicy(input?: PmLoopPolicyInput | null) {
  const maxIterations =
    input?.maxIterations && input.maxIterations > 0
      ? Math.min(Math.floor(input.maxIterations), 100)
      : DEFAULT_PM_LOOP_POLICY.maxIterations;
  const maxDurationMs =
    input?.maxDurationMs && input.maxDurationMs > 0
      ? Math.min(Math.floor(input.maxDurationMs), 60 * 60 * 1000)
      : DEFAULT_PM_LOOP_POLICY.maxDurationMs;
  const noProgressLimit =
    input?.noProgressLimit && input.noProgressLimit > 0
      ? Math.min(Math.floor(input.noProgressLimit), 20)
      : DEFAULT_PM_LOOP_POLICY.noProgressLimit;
  return {
    maxIterations,
    maxDurationMs,
    noProgressLimit,
    humanGateRequired: input?.humanGateRequired ?? false,
    humanGateReason: input?.humanGateReason?.trim() || null,
  };
}

function roleResponsibility(role: string | null): string {
  switch (role) {
    case AgentRole.ARCHITECT:
      return '拆解系统边界、关键依赖、接口和高风险决策。';
    case AgentRole.DEV:
      return '实现或细化可交付方案，产出可回流的文件、产物和工程结论。';
    case AgentRole.QA:
      return '验证验收标准、失败路径、回归风险和测试证据。';
    case AgentRole.DESIGNER:
      return '补齐界面结构、交互状态、视觉层级和可用性风险。';
    default:
      return '按当前 Agent 能力输出可执行结论、风险和下一步。';
  }
}

function buildRunBrief(input: {
  runId: string;
  threadId: string;
  workroomThreadId: string;
  question: string;
  context?: string | null;
  tasks: PlannedCollaborationTask[];
  loopPolicy?: PmLoopPolicyInput | null;
}): PmRunBrief {
  const policy = normalizeLoopPolicy(input.loopPolicy);
  return {
    runId: input.runId,
    threadId: input.threadId,
    workroomThreadId: input.workroomThreadId,
    requirementSummary: input.context
      ? `${summarizeText(input.question, 180)}；补充上下文：${summarizeText(input.context, 180)}`
      : summarizeText(input.question, 240),
    goals: [
      '完成 PM 拆解后的必需子任务并收敛为可交付结论。',
      '保留任务状态、失败、冲突、产物和测试证据，避免主线程刷屏。',
      '将关键产物和最终结论回流到主线程与 run workspace。',
    ],
    tasks: input.tasks.map((task) => ({
      targetAgentId: task.targetAgentId,
      role: task.role,
      title: task.taskTitle,
      prompt: task.taskPrompt,
      priority: task.priority,
      dependsOn: task.dependsOn,
      required: task.priority !== CollaborationTaskPriority.LOW,
    })),
    roleAssignments: input.tasks.map((task) => ({
      agentUserId: task.targetAgentId,
      role: task.role,
      responsibility: roleResponsibility(task.role),
    })),
    acceptanceCriteria: [
      '所有必需子任务达到终态，并且失败项已有降级或明确原因。',
      '验收标准、关键产物、测试结果和未解决风险已形成可追踪记录。',
      '最终报告已写入 workspace，并在主线程/工作室可见。',
    ],
    risks: [
      '子 Agent 可能失败、超时或被取消，PM 需要记录失败并尝试保留部分成功。',
      '同一产物或决策可能出现冲突，PM 必须进入冲突态或人工确认闸口。',
      'workspace 是服务端本地目录和权限 allowlist，不等价于 OS 级隔离。',
    ],
    termination: {
      normal: [
        '所有必需子任务完成或已有可接受降级。',
        '验收标准通过，并且关键产物、测试结果和最终报告已回流。',
        '没有开放冲突或需人工确认的阻塞项。',
      ],
      failure: [
        '必需子任务失败且无可用降级。',
        '连续无进展达到阈值。',
        '依赖缺失、权限不足或人工确认闸口未满足。',
        '达到最大执行时长、预算或轮次上限。',
      ],
      maxIterations: policy.maxIterations,
      maxDurationMs: policy.maxDurationMs,
      noProgressLimit: policy.noProgressLimit,
      humanGates: [
        '开放冲突需要 PM 或用户选择。',
        '部署、权限、预算或高风险变更需要用户确认。',
        policy.humanGateRequired ? policy.humanGateReason || '调用方要求人工确认' : '',
      ].filter(Boolean),
    },
    generatedAt: new Date().toISOString(),
  };
}

function buildInitialLoopState(input: {
  runId: string;
  runBrief: PmRunBrief;
  loopPolicy?: PmLoopPolicyInput | null;
}): PmControlledLoopState {
  const policy = normalizeLoopPolicy(input.loopPolicy);
  const now = new Date();
  return {
    runId: input.runId,
    status: policy.humanGateRequired ? PmLoopTerminationStatus.NEEDS_CONFIRMATION : PmLoopTerminationStatus.RUNNING,
    iteration: 0,
    maxIterations: policy.maxIterations,
    startedAt: now.toISOString(),
    updatedAt: now.toISOString(),
    deadlineAt: new Date(now.getTime() + policy.maxDurationMs).toISOString(),
    noProgressCount: 0,
    noProgressLimit: policy.noProgressLimit,
    humanGateRequired: policy.humanGateRequired,
    humanGateReason: policy.humanGateReason,
    lastProgressKey: null,
    terminationReason: policy.humanGateRequired ? policy.humanGateReason || 'Human confirmation gate is required before dispatch' : null,
    normalTerminationCriteria: input.runBrief.termination.normal,
    failureTerminationCriteria: input.runBrief.termination.failure,
    history: [],
  };
}

function markdownList(items: string[]): string[] {
  return items.length > 0 ? items.map((item) => `- ${item}`) : ['- 无'];
}

function buildRunBriefDocument(runBrief: PmRunBrief): string {
  return [
    '# PM Run Brief',
    '',
    `- run: ${runBrief.runId}`,
    `- thread: ${runBrief.threadId}`,
    `- workroom: ${runBrief.workroomThreadId}`,
    `- generatedAt: ${runBrief.generatedAt}`,
    '',
    '## 需求摘要',
    runBrief.requirementSummary,
    '',
    '## 目标',
    ...markdownList(runBrief.goals),
    '',
    '## 任务拆解',
    ...runBrief.tasks.map((task) => {
      const dependsOn = task.dependsOn.length ? task.dependsOn.join(', ') : 'none';
      return `- ${task.title}（${task.role || 'AGENT'}，${task.priority}，required=${task.required}，dependsOn=${dependsOn}）：${task.prompt}`;
    }),
    '',
    '## 角色分工',
    ...runBrief.roleAssignments.map((assignment) => `- ${assignment.agentUserId}（${assignment.role || 'AGENT'}）：${assignment.responsibility}`),
    '',
    '## 验收标准',
    ...markdownList(runBrief.acceptanceCriteria),
    '',
    '## 风险',
    ...markdownList(runBrief.risks),
    '',
    '## 终止条件',
    '### 正常终止',
    ...markdownList(runBrief.termination.normal),
    '',
    '### 失败终止',
    ...markdownList(runBrief.termination.failure),
    '',
    '### 循环边界',
    `- maxIterations: ${runBrief.termination.maxIterations}`,
    `- maxDurationMs: ${runBrief.termination.maxDurationMs}`,
    `- noProgressLimit: ${runBrief.termination.noProgressLimit}`,
    `- humanGates: ${runBrief.termination.humanGates.join('；') || 'none'}`,
  ].join('\n');
}

function loopProgressKey(run: CollaborationRow): string {
  const participantKey = run.participants
    .map((participant) => `${participant.id}:${participant.state}:${participant.invocation?.state || 'NO_INVOCATION'}:${participant.resultDigest ? 'R' : '-'}`)
    .join('|');
  const conflictKey = run.conflicts.map((conflict) => `${conflict.id}:${conflict.state}`).join('|');
  return `${run.state}|${participantKey}|${conflictKey}`;
}

function buildLoopSnapshot(input: {
  run: CollaborationRow;
  iteration: number;
  action: PmLoopIterationSnapshot['action'];
  summary: string;
  progressMade: boolean;
}): PmLoopIterationSnapshot {
  const participantStates = Object.fromEntries(input.run.participants.map((participant) => [participant.id, participant.state]));
  const states = input.run.participants.map((participant) => participant.state);
  const failedStates = [
    CollaborationParticipantState.FAILED,
    CollaborationParticipantState.CANCELED,
    CollaborationParticipantState.TIMED_OUT,
    CollaborationParticipantState.SKIPPED,
  ];
  return {
    iteration: input.iteration,
    at: new Date().toISOString(),
    action: input.action,
    summary: input.summary,
    participantStates,
    completedCount: states.filter((state) => state === CollaborationParticipantState.COMPLETED).length,
    failedCount: states.filter((state) => failedStates.includes(state as CollaborationParticipantState)).length,
    pendingCount: states.filter((state) => state === CollaborationParticipantState.PENDING).length,
    runningCount: states.filter((state) => state === CollaborationParticipantState.RUNNING).length,
    skippedCount: states.filter((state) => state === CollaborationParticipantState.SKIPPED).length,
    conflictCount: input.run.conflicts.filter((conflict) => conflict.state === CollaborationConflictState.OPEN).length,
    progressMade: input.progressMade,
  };
}

function appendLoopSnapshot(
  state: PmControlledLoopState,
  snapshot: PmLoopIterationSnapshot
): PmControlledLoopState {
  return {
    ...state,
    iteration: snapshot.iteration,
    updatedAt: snapshot.at,
    history: [...state.history, snapshot].slice(-PM_LOOP_HISTORY_LIMIT),
  };
}

async function createWorkroomThread(input: {
  runId: string;
  parentThreadId: string;
  initiatorId: string;
  callbackToId: string;
  targets: string[];
  question: string;
}) {
  const parentThread = await prisma.thread.findUnique({
    where: { id: input.parentThreadId },
    include: { members: true },
  });
  if (!parentThread) {
    throw createCollaborationError('Thread not found', 404, 'THREAD_NOT_FOUND');
  }

  const parentMemberIds = new Set(parentThread.members.map((member) => member.userId));
  const workroomMemberIds = Array.from(
    new Set([input.initiatorId, input.callbackToId, ...input.targets].filter((userId) => parentMemberIds.has(userId)))
  );
  const title = summarizeText(input.question, 52);
  return prisma.thread.create({
    data: {
      type: 'WORKROOM',
      name: `工作室 · ${title}`,
      members: {
        create: workroomMemberIds.map((userId) => ({ userId })),
      },
    },
    include: {
      members: {
        include: { user: true },
      },
    },
  });
}

async function buildBaseHandoffDigest(input: {
  runId: string;
  threadId: string;
  parentThreadId?: string;
  question: string;
  context?: string | null;
  plan: string;
  sourceMessageId: string;
  callbackToId: string;
  triggerUserId: string;
  workspace?: AgentWorkspaceContext | null;
}): Promise<AgentHandoffDigest> {
  type ArtifactRefRow = {
    id: string;
    messageId: string;
    kind: string;
    title: string;
    versionId: string;
    version: number;
    sourceMessageId: string | null;
  };
  const previousAgentMessages = await prisma.message.findMany({
    where: {
      threadId: input.parentThreadId || input.threadId,
      sender: { type: 'AGENT' },
    },
    include: { sender: true },
    orderBy: { createdAt: 'desc' },
    take: 6,
  });
  const artifactRows = await prisma.$queryRaw<ArtifactRefRow[]>`
    SELECT
      a.id,
      a.messageId,
      a.kind,
      a.title,
      av.id AS versionId,
      av.version,
      av.sourceMessageId
    FROM artifacts a
    JOIN artifact_versions av ON av.artifactId = a.id
    WHERE a.threadId = ${input.parentThreadId || input.threadId}
      AND av.version = (
        SELECT MAX(inner_av.version)
        FROM artifact_versions inner_av
        WHERE inner_av.artifactId = a.id
      )
    ORDER BY a.createdAt DESC
    LIMIT 8
  `;
  const completedConclusions = uniqueStrings(
    previousAgentMessages
      .reverse()
      .map((message) => `${message.sender.nickname || message.sender.username}: ${summarizeText(message.content, 180)}`),
    6
  );

  return {
    summary: [
      `需求摘要：${summarizeText(input.question, 240)}`,
      input.context ? `补充上下文：${summarizeText(input.context, 240)}` : null,
      `PM 计划：${summarizeText(input.plan, 420)}`,
    ]
      .filter(Boolean)
      .join('\n'),
    taskGoal: input.question,
    completedConclusions,
    openQuestions: ['请各 Agent 补齐本角色视角下的未决问题、风险和下一步。'],
    artifactRefs: artifactRows.map((artifact) => ({
      artifactId: artifact.id,
      messageId: artifact.messageId,
      kind: artifact.kind,
      title: artifact.title,
      version: artifact.version,
      versionId: artifact.versionId,
      sourceMessageId: artifact.sourceMessageId,
    })),
    roleConstraints: ['遵循本次 PM 协同计划', '保留 sourceMessageId / invocationId / providerSessionId 追踪链', '输出可回流给 PM 汇总的结论'],
    sourceMessageId: input.sourceMessageId,
    collaborationId: input.runId,
    callbackToId: input.callbackToId,
    triggerUserId: input.triggerUserId,
    context: input.context || null,
    workspace: input.workspace || null,
    generatedAt: new Date().toISOString(),
  };
}

function buildPmWorkspaceContext(input: {
  workspace: RunWorkspaceDTO;
  agentUserId: string;
}): AgentWorkspaceContext {
  return {
    workspaceId: input.workspace.id,
    collaborationId: input.workspace.collaborationId,
    threadId: input.workspace.threadId,
    runId: input.workspace.collaborationId,
    relativePath: input.workspace.relativePath,
    agentUserId: input.agentUserId,
    permissions: {
      canRead: true,
      canWrite: false,
      canExecute: false,
      commandAllowlist: [],
    },
  };
}

function buildWorkspacePlanDocument(input: {
  question: string;
  threadId: string;
  runId: string;
  workroomThreadId: string;
  plan: string;
  tasks: PlannedCollaborationTask[];
}) {
  return [
    `# Run Workspace Plan`,
    '',
    `- run: ${input.runId}`,
    `- thread: ${input.threadId}`,
    `- workroom: ${input.workroomThreadId}`,
    `- question: ${input.question}`,
    '',
    input.plan,
    '',
    '## Agent Permissions',
    ...input.tasks.map((task) => `- ${task.targetAgentId}: read/write${task.role === AgentRole.DEV || task.role === AgentRole.QA ? '/execute' : ''}`),
  ].join('\n');
}

function buildTaskWorkspaceDocument(input: {
  runId: string;
  participantId: string;
  task: PlannedCollaborationTask;
}) {
  return [
    `# ${input.task.taskTitle}`,
    '',
    `- run: ${input.runId}`,
    `- participant: ${input.participantId}`,
    `- agent: ${input.task.targetAgentId}`,
    `- role: ${input.task.role || 'AGENT'}`,
    `- priority: ${input.task.priority}`,
    `- dependsOn: ${input.task.dependsOn.length ? input.task.dependsOn.join(', ') : 'none'}`,
    '',
    input.task.taskPrompt,
  ].join('\n');
}

function buildLoopStateDocument(loopState: PmControlledLoopState): string {
  return [
    '# PM Controlled Loop State',
    '',
    `- run: ${loopState.runId}`,
    `- status: ${loopState.status}`,
    `- iteration: ${loopState.iteration}/${loopState.maxIterations}`,
    `- startedAt: ${loopState.startedAt}`,
    `- updatedAt: ${loopState.updatedAt}`,
    `- deadlineAt: ${loopState.deadlineAt}`,
    `- noProgressCount: ${loopState.noProgressCount}/${loopState.noProgressLimit}`,
    `- humanGateRequired: ${loopState.humanGateRequired}`,
    `- humanGateReason: ${loopState.humanGateReason || 'none'}`,
    `- terminationReason: ${loopState.terminationReason || 'none'}`,
    '',
    '## 正常终止条件',
    ...markdownList(loopState.normalTerminationCriteria),
    '',
    '## 失败终止条件',
    ...markdownList(loopState.failureTerminationCriteria),
    '',
    '## 循环历史',
    ...(
      loopState.history.length
        ? loopState.history.map((item) =>
            `- #${item.iteration} ${item.action} progress=${item.progressMade} completed=${item.completedCount} failed=${item.failedCount} pending=${item.pendingCount} running=${item.runningCount} conflicts=${item.conflictCount}：${item.summary}`
          )
        : ['- 暂无']
    ),
  ].join('\n');
}

function buildFinalReportDocument(finalReport: PmFinalReport): string {
  return [
    '# PM Final Report',
    '',
    `- run: ${finalReport.runId}`,
    `- status: ${finalReport.status}`,
    `- generatedAt: ${finalReport.generatedAt}`,
    `- terminationReason: ${finalReport.terminationReason}`,
    '',
    '## 最终产物链接',
    ...(
      finalReport.finalArtifactLinks.length
        ? finalReport.finalArtifactLinks.map((artifact) => `- ${artifact.title} v${artifact.version}: artifact=${artifact.artifactId}, message=${artifact.messageId}`)
        : ['- 无']
    ),
    '',
    '## Workspace 文件',
    ...(
      finalReport.workspaceLinks.length
        ? finalReport.workspaceLinks.map((file) => `- ${file.path}${file.contentType ? ` (${file.contentType})` : ''}`)
        : ['- 无']
    ),
    '',
    '## 部署状态',
    finalReport.deploymentStatus,
    '',
    '## 测试结果',
    ...markdownList(finalReport.testResults),
    '',
    '## 未解决风险',
    ...markdownList(finalReport.unresolvedRisks),
    '',
    '## 失败项',
    ...markdownList(finalReport.failedItems),
    '',
    '## 后续建议',
    ...markdownList(finalReport.followUps),
  ].join('\n');
}

async function persistPmDocument(input: {
  run: CollaborationRow;
  path: string;
  content: string;
  source: string;
  messageId?: string | null;
}) {
  if (!input.run.workspace) {
    return;
  }
  await writeWorkspaceFile({
    workspaceId: input.run.workspace.id,
    actorId: input.run.initiatorId,
    path: input.path,
    content: input.content,
    contentType: 'text/markdown',
    operation: WorkspaceFileOperation.PM_DOCUMENT,
    messageId: input.messageId ?? null,
    metadata: {
      source: input.source,
      collaborationId: input.run.id,
    },
    enforcePermission: false,
  });
}

function parseLoopState(run: CollaborationRow): PmControlledLoopState | null {
  return parseJsonObject<PmControlledLoopState>(run.loopState);
}

function parseRunBrief(run: CollaborationRow): PmRunBrief | null {
  return parseJsonObject<PmRunBrief>(run.runBrief);
}

function fallbackLoopState(run: CollaborationRow): PmControlledLoopState {
  const now = new Date();
  const startedAt = run.startedAt || run.createdAt || now;
  const runBrief = parseRunBrief(run);
  return {
    runId: run.id,
    status: PmLoopTerminationStatus.RUNNING,
    iteration: 0,
    maxIterations: runBrief?.termination.maxIterations ?? DEFAULT_PM_LOOP_POLICY.maxIterations,
    startedAt: startedAt.toISOString(),
    updatedAt: now.toISOString(),
    deadlineAt: new Date(startedAt.getTime() + (runBrief?.termination.maxDurationMs ?? DEFAULT_PM_LOOP_POLICY.maxDurationMs)).toISOString(),
    noProgressCount: 0,
    noProgressLimit: runBrief?.termination.noProgressLimit ?? DEFAULT_PM_LOOP_POLICY.noProgressLimit,
    humanGateRequired: false,
    humanGateReason: null,
    lastProgressKey: null,
    terminationReason: null,
    normalTerminationCriteria: runBrief?.termination.normal ?? [
      '所有必需子任务完成、验收标准通过、关键产物形成并回流。',
    ],
    failureTerminationCriteria: runBrief?.termination.failure ?? [
      '必需子任务失败且无可用降级、连续无进展、依赖缺失、权限不足或达到上限。',
    ],
    history: [],
  };
}

function applyLoopLimits(state: PmControlledLoopState, now = new Date()): PmControlledLoopState {
  if (state.status !== PmLoopTerminationStatus.RUNNING) {
    return state;
  }
  if (state.humanGateRequired) {
    return {
      ...state,
      status: PmLoopTerminationStatus.NEEDS_CONFIRMATION,
      terminationReason: state.humanGateReason || 'Human confirmation gate is required',
    };
  }
  if (state.iteration > state.maxIterations) {
    return {
      ...state,
      status: PmLoopTerminationStatus.FAILED,
      terminationReason: `Reached maxIterations ${state.maxIterations}`,
    };
  }
  if (now.getTime() > new Date(state.deadlineAt).getTime()) {
    return {
      ...state,
      status: PmLoopTerminationStatus.FAILED,
      terminationReason: `Reached maxDuration deadline ${state.deadlineAt}`,
    };
  }
  if (state.noProgressCount >= state.noProgressLimit) {
    return {
      ...state,
      status: PmLoopTerminationStatus.FAILED,
      terminationReason: `No progress for ${state.noProgressCount} consecutive loop checks`,
    };
  }
  return state;
}

async function recordPmLoopCheckpoint(input: {
  run: CollaborationRow;
  action: PmLoopIterationSnapshot['action'];
  summary: string;
  forceProgress?: boolean;
  terminalStatus?: PmLoopTerminationStatus.NORMAL | PmLoopTerminationStatus.FAILED | PmLoopTerminationStatus.NEEDS_CONFIRMATION;
  terminationReason?: string | null;
}): Promise<PmControlledLoopState> {
  const previous = parseLoopState(input.run) || fallbackLoopState(input.run);
  const progressKey = loopProgressKey(input.run);
  const progressMade = input.forceProgress === true || previous.lastProgressKey !== progressKey;
  const snapshot = buildLoopSnapshot({
    run: input.run,
    iteration: previous.iteration + 1,
    action: input.action,
    summary: input.summary,
    progressMade,
  });
  let nextState = appendLoopSnapshot(previous, snapshot);
  nextState = {
    ...nextState,
    noProgressCount: progressMade ? 0 : previous.noProgressCount + 1,
    lastProgressKey: progressMade ? progressKey : previous.lastProgressKey,
  };

  if (input.terminalStatus) {
    nextState = {
      ...nextState,
      status: input.terminalStatus,
      terminationReason: input.terminationReason || nextState.terminationReason,
      humanGateRequired: input.terminalStatus === PmLoopTerminationStatus.NEEDS_CONFIRMATION,
    };
  } else {
    nextState = applyLoopLimits(nextState);
  }

  await updateCollaborationRun(input.run.id, {
    loopState: JSON.stringify(nextState),
  });
  await persistPmDocument({
    run: input.run,
    path: 'pm/loop-state.md',
    content: buildLoopStateDocument(nextState),
    source: 'collaboration.loopState',
  });

  if (input.run.workroomThreadId) {
    await emitSystemMessage(
      input.run.workroomThreadId,
      [
        `PM 循环进度：#${snapshot.iteration} ${snapshot.action}`,
        `状态：${nextState.status}`,
        `摘要：${snapshot.summary}`,
        `进展：${snapshot.progressMade ? '有' : '无'}；无进展次数：${nextState.noProgressCount}/${nextState.noProgressLimit}`,
        nextState.terminationReason ? `终止/闸口原因：${nextState.terminationReason}` : null,
      ]
        .filter(Boolean)
        .join('\n')
    );
  }

  return nextState;
}

function uniqueArtifactRefs(digests: AgentResultDigest[]): AgentResultDigest['artifactRefs'] {
  const refs = digests.flatMap((digest) => digest.artifactRefs);
  const byKey = new Map(refs.map((artifact) => [`${artifact.artifactId}:${artifact.versionId}`, artifact]));
  return Array.from(byKey.values());
}

async function summarizeDeploymentStatus(run: CollaborationRow): Promise<string> {
  const threadIds = [run.threadId, run.workroomThreadId].filter((value): value is string => Boolean(value));
  if (threadIds.length === 0) {
    return 'none';
  }
  const rows = await prisma.$queryRaw<Array<{ status: string; count: number }>>`
    SELECT status, COUNT(*) AS count
    FROM artifact_deployments
    WHERE threadId = ${threadIds[0]}
       OR threadId = ${threadIds[1] ?? threadIds[0]}
    GROUP BY status
    ORDER BY status ASC
  `;
  if (rows.length === 0) {
    return 'none';
  }
  return rows.map((row) => `${row.status}:${Number(row.count)}`).join(', ');
}

async function buildFinalReport(run: CollaborationRow, loopState: PmControlledLoopState, terminationReason: string): Promise<PmFinalReport> {
  const resultDigests = await collectParticipantResultDigests(run);
  const finalArtifactLinks = uniqueArtifactRefs(resultDigests);
  const qaResults = run.participants
    .filter((participant) => participant.role === AgentRole.QA || /qa|test|测试|验收/i.test(participant.taskTitle || ''))
    .map((participant) => {
      const digest = parseJsonObject<AgentResultDigest>(participant.resultDigest) || participant.invocation?.resultDigest || null;
      return digest?.summary
        ? `${participant.targetUser.nickname || participant.targetUser.username}: ${digest.summary}`
        : `${participant.targetUser.nickname || participant.targetUser.username}: ${participant.state}`;
    });
  const failedItems = run.participants
    .filter((participant) =>
      [
        CollaborationParticipantState.FAILED,
        CollaborationParticipantState.CANCELED,
        CollaborationParticipantState.TIMED_OUT,
        CollaborationParticipantState.SKIPPED,
      ].includes(participant.state as CollaborationParticipantState)
    )
    .map((participant) => `${participant.taskTitle || participant.targetUserId}: ${participant.state}${participant.errorMessage ? ` - ${participant.errorMessage}` : ''}`);
  const conflictRisks = run.conflicts
    .filter((conflict) => conflict.state === CollaborationConflictState.OPEN)
    .map((conflict) => `开放冲突 ${conflict.type}:${conflict.subjectKey}`);
  const openQuestions = uniqueStrings(resultDigests.flatMap((digest) => digest.openQuestions), 12);
  const workspaceLinks = (run.workspace?.files || []).map((file) => ({
    path: file.path,
    contentType: file.contentType,
  }));
  const status =
    run.state === CollaborationRunState.COMPLETED
      ? PmLoopTerminationStatus.NORMAL
      : PmLoopTerminationStatus.FAILED;

  return {
    runId: run.id,
    generatedAt: new Date().toISOString(),
    status,
    terminationReason,
    finalArtifactLinks,
    workspaceLinks,
    deploymentStatus: await summarizeDeploymentStatus(run),
    testResults: qaResults.length > 0 ? qaResults : ['未检测到 QA 子任务结果，需 QA 在 TT 阶段补充独立验证。'],
    unresolvedRisks: uniqueStrings([...conflictRisks, ...openQuestions, loopState.terminationReason], 12),
    failedItems,
    followUps:
      status === PmLoopTerminationStatus.NORMAL
        ? ['基于最终报告继续发布或交付给用户。']
        : [
            failedItems.length ? '重试或降级失败子任务。' : '',
            conflictRisks.length ? '由 PM 或用户处理开放冲突。' : '',
            loopState.terminationReason ? `处理终止原因：${loopState.terminationReason}` : '',
          ].filter(Boolean),
  };
}

async function persistFinalReportForRun(input: {
  run: CollaborationRow;
  loopState: PmControlledLoopState;
  terminationReason: string;
}): Promise<PmFinalReport> {
  const finalReport = await buildFinalReport(input.run, input.loopState, input.terminationReason);
  await updateCollaborationRun(input.run.id, {
    finalReport: JSON.stringify(finalReport),
  });
  await persistPmDocument({
    run: input.run,
    path: 'pm/final-report.md',
    content: buildFinalReportDocument(finalReport),
    source: 'collaboration.finalReport',
  });
  return finalReport;
}

function buildParticipantHandoffDigest(input: {
  baseDigest: AgentHandoffDigest;
  participantId: string;
  targetAgentId: string;
  task: PlannedCollaborationTask;
  invocationId: string;
  providerSessionId: string | null;
  rootInvocationId: string;
  dependsOn: string[];
  workspace?: AgentWorkspaceContext | null;
}): AgentHandoffDigest {
  return {
    ...input.baseDigest,
    summary: [
      input.baseDigest.summary,
      `当前子任务：${input.task.taskTitle}（${input.task.role || 'AGENT'}，优先级 ${input.task.priority}）`,
      `子任务说明：${input.task.taskPrompt}`,
      input.dependsOn.length > 0 ? `依赖 Agent：${input.dependsOn.join(', ')}` : '依赖 Agent：无',
    ].join('\n'),
    taskGoal: input.task.taskPrompt,
    roleConstraints: uniqueStrings(
      [
        ...input.baseDigest.roleConstraints,
        input.task.role ? `以 ${input.task.role} 角色回答` : '按当前 Agent 角色回答',
        `子任务标题：${input.task.taskTitle}`,
      ],
      10
    ),
    invocationId: input.invocationId,
    providerSessionId: input.providerSessionId,
    parentInvocationId: null,
    rootInvocationId: input.rootInvocationId,
    participantId: input.participantId,
    taskTitle: input.task.taskTitle,
    taskPrompt: input.task.taskPrompt,
    targetAgentId: input.targetAgentId,
    workspace: input.workspace || input.baseDigest.workspace || null,
    generatedAt: new Date().toISOString(),
  };
}

function extractLineValues(content: string, labels: string[]): string[] {
  const values: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim().replace(/^[-*]\s*/, '');
    for (const label of labels) {
      if (trimmed.startsWith(label)) {
        const value = trimmed.slice(label.length).replace(/^[:：]\s*/, '').trim();
        if (value) {
          values.push(value);
        }
      }
    }
  }
  return values;
}

function summarizeAgentOutput(content: string): AgentOutputSummary {
  const explicitConclusions = extractLineValues(content, ['已完成结论', '结论', '完成项', 'Done', 'Conclusion']);
  const explicitQuestions = extractLineValues(content, ['未决问题', '问题', 'Open questions', 'Open Question', 'TODO']);
  const bulletConclusions = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+/.test(line) && !/问题|风险|TODO|Open/i.test(line))
    .map((line) => line.replace(/^[-*]\s+/, ''))
    .slice(0, 4);

  return {
    summary: summarizeText(content, 420),
    completedConclusions: uniqueStrings([...explicitConclusions, ...bulletConclusions, summarizeText(content, 220)], 6),
    openQuestions: uniqueStrings(explicitQuestions, 6),
  };
}

function extractSignalMatches(text: string, pattern: RegExp): string[] {
  const matches = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const value = match[1]?.trim();
    if (value) {
      matches.add(value.toLowerCase());
    }
  }
  return Array.from(matches);
}

function normalizeInvocation(invocation: any) {
  if (!invocation) {
    return null;
  }

  return {
    id: invocation.id,
    threadId: invocation.threadId,
    agentUserId: invocation.agentUserId,
    sourceMessageId: invocation.sourceMessageId,
    providerSessionId: invocation.providerSessionId ?? null,
    collaborationId: invocation.collaborationId ?? null,
    parentInvocationId: invocation.parentInvocationId,
    rootInvocationId: invocation.rootInvocationId,
    depth: invocation.depth,
    origin: invocation.origin,
    state: invocation.state,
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

function toDto(run: CollaborationRow): CollaborationRunDTO {
  return {
    id: run.id,
    threadId: run.threadId,
    workroomThreadId: run.workroomThreadId,
    workroomThread: run.workroomThread,
    workspace: run.workspace,
    initiatorId: run.initiatorId,
    callbackToId: run.callbackToId,
    question: run.question,
    context: run.context,
    plan: run.plan,
    runBrief: parseJsonObject<PmRunBrief>(run.runBrief),
    loopState: parseJsonObject<PmControlledLoopState>(run.loopState),
    finalReport: parseJsonObject<PmFinalReport>(run.finalReport),
    handoffDigest: parseJsonObject<AgentHandoffDigest>(run.handoffDigest),
    dispatchStrategy: 'parallel',
    triggerType: run.triggerType as CollaborationTriggerType,
    searchEvidenceRefs: run.searchEvidenceRefs ? JSON.parse(run.searchEvidenceRefs) : [],
    overrideReason: run.overrideReason,
    idempotencyKey: run.idempotencyKey,
    timeoutMs: run.timeoutMs,
    state: run.state as CollaborationRunState,
    errorMessage: run.errorMessage,
    canceledById: run.canceledById,
    createdAt: run.createdAt.toISOString(),
    startedAt: run.startedAt?.toISOString() ?? null,
    finishedAt: run.finishedAt?.toISOString() ?? null,
    canceledAt: run.canceledAt?.toISOString() ?? null,
    participants: run.participants.map((participant) => ({
      id: participant.id,
      collaborationId: participant.collaborationId,
      targetUserId: participant.targetUserId,
      role: participant.role,
      taskTitle: participant.taskTitle,
      taskPrompt: participant.taskPrompt,
      priority: participant.priority,
      dependsOn: parseJsonArray(participant.dependsOn),
      state: participant.state as CollaborationParticipantState,
      errorMessage: participant.errorMessage,
      handoffDigest: parseJsonObject<AgentHandoffDigest>(participant.handoffDigest),
      resultDigest: parseJsonObject<AgentResultDigest>(participant.resultDigest),
      createdAt: participant.createdAt.toISOString(),
      startedAt: participant.startedAt?.toISOString() ?? null,
      finishedAt: participant.finishedAt?.toISOString() ?? null,
      targetUser: {
        id: participant.targetUser.id,
        username: participant.targetUser.username,
        nickname: participant.targetUser.nickname,
        type: participant.targetUser.type as any,
        status: participant.targetUser.status as any,
        createdAt: participant.targetUser.createdAt.toISOString(),
      },
      invocation: participant.invocation,
    })),
    conflicts: run.conflicts.map((conflict) => ({
      id: conflict.id,
      collaborationId: conflict.collaborationId,
      type: conflict.type as CollaborationConflictType,
      subjectKey: conflict.subjectKey,
      state: conflict.state as CollaborationConflictState,
      participantIds: parseJsonArray(conflict.participantIds),
      details: conflict.details,
      createdAt: conflict.createdAt.toISOString(),
      resolvedAt: conflict.resolvedAt?.toISOString() ?? null,
    })),
  };
}

function emitCollaborationUpdate(collaboration: CollaborationRunDTO): void {
  getSocketServer()?.to(`thread:${collaboration.threadId}`).emit('collaboration:update', { collaboration });
}

async function loadCollaboration(collaborationId: string): Promise<CollaborationRow | null> {
  const run = await findCollaborationRunById(collaborationId);
  if (!run) {
    return null;
  }

  const participants = await listCollaborationParticipantsByRunId(collaborationId);
  const participantsWithUsers: ParticipantWithUser[] = [];
  for (const participant of participants) {
    const targetUser = await prisma.user.findUnique({ where: { id: participant.targetUserId } });
    if (!targetUser) {
      continue;
    }
    const invocation = participant.invocationId ? normalizeInvocation(await findInvocationById(participant.invocationId)) : null;
    participantsWithUsers.push({
      ...participant,
      targetUser: {
        id: targetUser.id,
        username: targetUser.username,
        nickname: targetUser.nickname,
        type: targetUser.type,
        status: targetUser.status,
        createdAt: targetUser.createdAt,
      },
      invocation,
    });
  }

  const conflicts = await listCollaborationConflictsByRunId(collaborationId);
  const workspace = await getRunWorkspaceByCollaborationId(collaborationId);
  const workroomThread = run.workroomThreadId
    ? await prisma.thread.findUnique({
        where: { id: run.workroomThreadId },
        include: { members: { include: { user: true } } },
      })
    : null;
  const dto = {
    ...run,
    workroomThread: workroomThread ? serializeThread(workroomThread) : null,
    workspace,
    participants: participantsWithUsers,
    conflicts,
  };
  if (dto.workroomThread) {
    dto.workroomThread.parentThreadId = run.threadId;
    dto.workroomThread.collaborationId = run.id;
  }
  return dto;
}

async function persistParticipantState(participantId: string, state: CollaborationParticipantState, errorMessage?: string | null) {
  await updateCollaborationParticipant(participantId, {
    state,
    errorMessage: errorMessage ?? null,
    startedAt: state === CollaborationParticipantState.RUNNING ? new Date() : undefined,
    finishedAt: TERMINAL_PARTICIPANT_STATES.includes(state) ? new Date() : undefined,
  });
}

async function startReadyParticipants(collaborationId: string): Promise<number> {
  const run = await loadCollaboration(collaborationId);
  if (!run || TERMINAL_RUN_STATES.includes(run.state as CollaborationRunState)) {
    return 0;
  }

  const completedTargetIds = new Set(
    run.participants
      .filter((participant) => participant.state === CollaborationParticipantState.COMPLETED)
      .map((participant) => participant.targetUserId)
  );
  const pending = run.participants.filter((participant) => participant.state === CollaborationParticipantState.PENDING);
  let dispatchedCount = 0;
  pending.sort((left, right) => {
    const priorityRank = {
      [CollaborationTaskPriority.HIGH]: 0,
      [CollaborationTaskPriority.NORMAL]: 1,
      [CollaborationTaskPriority.LOW]: 2,
    } as Record<string, number>;
    return (priorityRank[left.priority] ?? 1) - (priorityRank[right.priority] ?? 1);
  });

  for (const participant of pending) {
    const dependsOn = parseJsonArray(participant.dependsOn);
    const ready = dependsOn.every((dependency) => completedTargetIds.has(dependency));
    if (!ready || !participant.invocationId) {
      continue;
    }

    await persistParticipantState(participant.id, CollaborationParticipantState.RUNNING);
    void dispatchSingleInvocation(participant.invocationId);
    dispatchedCount += 1;
  }
  return dispatchedCount;
}

async function markBlockedDependents(collaborationId: string): Promise<void> {
  const run = await loadCollaboration(collaborationId);
  if (!run || TERMINAL_RUN_STATES.includes(run.state as CollaborationRunState)) {
    return;
  }

  const failedTargetIds = new Set(
    run.participants
      .filter((participant) =>
        [
          CollaborationParticipantState.FAILED,
          CollaborationParticipantState.CANCELED,
          CollaborationParticipantState.TIMED_OUT,
          CollaborationParticipantState.SKIPPED,
        ].includes(participant.state as CollaborationParticipantState)
      )
      .map((participant) => participant.targetUserId)
  );

  for (const participant of run.participants) {
    if (participant.state !== CollaborationParticipantState.PENDING) {
      continue;
    }
    const blockedBy = parseJsonArray(participant.dependsOn).find((dependency) => failedTargetIds.has(dependency));
    if (blockedBy) {
      await persistParticipantState(
        participant.id,
        CollaborationParticipantState.SKIPPED,
        `Dependency ${blockedBy} did not complete`
      );
    }
  }
}

async function detectConflicts(run: CollaborationRow): Promise<number> {
  const completed = run.participants.filter(
    (participant) => participant.state === CollaborationParticipantState.COMPLETED && participant.invocation?.placeholderMessageId
  );
  const subjectToParticipants = new Map<string, Set<string>>();

  for (const participant of completed) {
    const message = await prisma.message.findUnique({ where: { id: participant.invocation!.placeholderMessageId! } });
    if (!message) {
      continue;
    }
    const subjects = [
      ...extractSignalMatches(message.content, /\[conflict:artifact:([^\]\n]+)\]/gi).map((subject) => `ARTIFACT:${subject}`),
      ...extractSignalMatches(message.content, /\[conflict:decision:([^\]\n]+)\]/gi).map((subject) => `DECISION:${subject}`),
    ];
    for (const subject of subjects) {
      if (!subjectToParticipants.has(subject)) {
        subjectToParticipants.set(subject, new Set());
      }
      subjectToParticipants.get(subject)!.add(participant.id);
    }
  }

  let createdCount = 0;
  for (const [key, participantIds] of subjectToParticipants) {
    if (participantIds.size < 2) {
      continue;
    }
    const [type, subjectKey] = key.split(':', 2);
    await insertCollaborationConflict({
      id: randomUUID(),
      collaborationId: run.id,
      type,
      subjectKey,
      participantIds: JSON.stringify(Array.from(participantIds)),
      details: `Multiple agents produced conflicting ${type.toLowerCase()} result for ${subjectKey}`,
      state: CollaborationConflictState.OPEN,
      createdAt: new Date(),
      resolvedAt: null,
    });
    if (run.workroomThreadId) {
      await emitSystemMessage(
        run.workroomThreadId,
        [
          `冲突记录：${type}:${subjectKey}`,
          `参与子任务：${Array.from(participantIds).join(', ')}`,
          `详情：Multiple agents produced conflicting ${type.toLowerCase()} result for ${subjectKey}`,
        ].join('\n')
      );
    }
    createdCount += 1;
  }

  return createdCount;
}

async function collectParticipantResultDigests(run: CollaborationRow): Promise<AgentResultDigest[]> {
  const digests: AgentResultDigest[] = [];
  for (const participant of run.participants) {
    const digest =
      parseJsonObject<AgentResultDigest>(participant.resultDigest) ||
      (participant.invocation?.resultDigest ?? null);
    if (digest) {
      digests.push(digest);
    }
  }
  return digests;
}

async function buildParentContextDigest(run: CollaborationRow): Promise<AgentHandoffDigest> {
  const resultDigests = await collectParticipantResultDigests(run);
  const artifactRefs = resultDigests.flatMap((digest) => digest.artifactRefs);
  const artifactRefsByKey = new Map(artifactRefs.map((artifact) => [`${artifact.artifactId}:${artifact.versionId}`, artifact]));
  const completedConclusions = uniqueStrings(
    resultDigests.flatMap((digest) => [
      `${digest.agentUserId}: ${digest.summary}`,
      ...digest.completedConclusions.map((item) => `${digest.agentUserId}: ${item}`),
    ]),
    12
  );
  const openQuestions = uniqueStrings(resultDigests.flatMap((digest) => digest.openQuestions), 10);

  return {
    summary: [
      `协作回流：${run.question}`,
      `子任务结果：${resultDigests.map((digest) => `${digest.agentUserId}: ${summarizeText(digest.summary, 120)}`).join('；') || '暂无完成结果'}`,
    ].join('\n'),
    taskGoal: run.question,
    completedConclusions,
    openQuestions,
    artifactRefs: Array.from(artifactRefsByKey.values()),
    roleConstraints: ['PM 可基于该回流摘要继续追问、补派任务或合并交付', '保留原 invocation trace，不重写 sourceMessageId/providerSessionId'],
    sourceMessageId: run.participants.find((participant) => participant.invocation?.sourceMessageId)?.invocation?.sourceMessageId || run.id,
    collaborationId: run.id,
    callbackToId: run.callbackToId,
    triggerUserId: run.initiatorId,
    context: run.context,
    workspace: run.workspace
      ? {
          workspaceId: run.workspace.id,
          collaborationId: run.workspace.collaborationId,
          threadId: run.workspace.threadId,
          runId: run.workspace.collaborationId,
          relativePath: run.workspace.relativePath,
          agentUserId: run.callbackToId,
          permissions: {
            canRead: true,
            canWrite: false,
            canExecute: false,
            commandAllowlist: [],
          },
        }
      : null,
    generatedAt: new Date().toISOString(),
  };
}

async function settleCollaboration(collaborationId: string): Promise<CollaborationRunDTO | null> {
  await markBlockedDependents(collaborationId);
  const dispatchedCount = await startReadyParticipants(collaborationId);

  const run = await loadCollaboration(collaborationId);
  if (!run) {
    return null;
  }

  if (TERMINAL_RUN_STATES.includes(run.state as CollaborationRunState)) {
    return toDto(run);
  }

  if (dispatchedCount > 0) {
    const dispatchLoopState = await recordPmLoopCheckpoint({
      run,
      action: 'DISPATCH_READY',
      summary: `PM 补派 ${dispatchedCount} 个依赖已满足的子任务。`,
      forceProgress: true,
    });
    if (dispatchLoopState.status === PmLoopTerminationStatus.FAILED) {
      await updateCollaborationRun(collaborationId, {
        state: CollaborationRunState.FAILED,
        finishedAt: new Date(),
        errorMessage: dispatchLoopState.terminationReason || 'PM controlled loop reached a failure bound',
      });
      const failedRun = await loadCollaboration(collaborationId);
      if (failedRun) {
        await persistFinalReportForRun({
          run: failedRun,
          loopState: dispatchLoopState,
          terminationReason: dispatchLoopState.terminationReason || 'PM controlled loop reached a failure bound',
        });
        return toDto((await loadCollaboration(collaborationId)) || failedRun);
      }
    }
  }

  const loopStateBeforeCheck = await recordPmLoopCheckpoint({
    run,
    action: 'CHECK_STATUS',
    summary: 'PM 检查子任务状态、依赖、失败和冲突，准备决定继续派发或终止。',
  });
  if (loopStateBeforeCheck.status === PmLoopTerminationStatus.FAILED) {
    await updateCollaborationRun(collaborationId, {
      state: CollaborationRunState.FAILED,
      finishedAt: new Date(),
      errorMessage: loopStateBeforeCheck.terminationReason || 'PM controlled loop reached a failure bound',
    });
    const refreshedForLimit = await loadCollaboration(collaborationId);
    if (refreshedForLimit) {
      await persistFinalReportForRun({
        run: refreshedForLimit,
        loopState: loopStateBeforeCheck,
        terminationReason: loopStateBeforeCheck.terminationReason || 'PM controlled loop reached a failure bound',
      });
      await emitSystemMessage(
        refreshedForLimit.threadId,
        `Collaboration FAILED: ${loopStateBeforeCheck.terminationReason || 'PM controlled loop reached a failure bound'}`
      );
      return toDto((await loadCollaboration(collaborationId)) || refreshedForLimit);
    }
    return null;
  }

  const states = run.participants.map((participant) => participant.state);
  const allTerminal = states.every((state) => TERMINAL_PARTICIPANT_STATES.includes(state as CollaborationParticipantState));
  const hasSuccess = states.some((state) => state === CollaborationParticipantState.COMPLETED);
  const hasFailure = states.some((state) =>
    [
      CollaborationParticipantState.FAILED,
      CollaborationParticipantState.CANCELED,
      CollaborationParticipantState.TIMED_OUT,
      CollaborationParticipantState.SKIPPED,
    ].includes(
      state as CollaborationParticipantState
    )
  );

  if (!allTerminal) {
    return toDto(run);
  }

  await detectConflicts(run);
  const refreshed = await loadCollaboration(collaborationId);
  if (!refreshed) {
    return null;
  }
  const hasOpenConflict = refreshed.conflicts.some((conflict) => conflict.state === CollaborationConflictState.OPEN);
  const nextState =
    hasOpenConflict
      ? CollaborationRunState.CONFLICTED
      : hasSuccess && hasFailure
        ? CollaborationRunState.PARTIAL
        : hasSuccess
          ? CollaborationRunState.COMPLETED
          : hasFailure
            ? CollaborationRunState.FAILED
            : CollaborationRunState.FAILED;
  const parentDigest = await buildParentContextDigest(refreshed);
  const terminalSummary =
    nextState === CollaborationRunState.COMPLETED
      ? '所有必需子任务完成，验收标准与关键回流记录已形成。'
      : nextState === CollaborationRunState.CONFLICTED
        ? '子任务完成但存在开放冲突，需要 PM 或用户处理。'
        : nextState === CollaborationRunState.PARTIAL
          ? '部分子任务失败或被跳过，已保留可用结果并记录降级。'
          : '必需子任务失败且没有可用成功结果。';
  const terminalLoopState = await recordPmLoopCheckpoint({
    run: refreshed,
    action:
      nextState === CollaborationRunState.CONFLICTED
        ? 'HANDLE_CONFLICT'
        : hasFailure
          ? 'HANDLE_FAILURE'
          : 'MERGE_RESULTS',
    summary: terminalSummary,
    forceProgress: true,
    terminalStatus: nextState === CollaborationRunState.COMPLETED ? PmLoopTerminationStatus.NORMAL : PmLoopTerminationStatus.FAILED,
    terminationReason: terminalSummary,
  });

  await updateCollaborationRun(collaborationId, {
    state: nextState,
    handoffDigest: JSON.stringify(parentDigest),
    finishedAt: new Date(),
    errorMessage:
      nextState === CollaborationRunState.COMPLETED
        ? null
        : nextState === CollaborationRunState.CONFLICTED
          ? 'Collaboration finished with open conflicts requiring PM resolution'
          : 'Collaboration finished with partial or failed participant results',
  });

  const timeout = collaborationTimeouts.get(collaborationId);
  if (timeout) {
    clearTimeout(timeout);
    collaborationTimeouts.delete(collaborationId);
  }

  const updated = await loadCollaboration(collaborationId);
  if (!updated) {
    return null;
  }

  const finalReport = await persistFinalReportForRun({
    run: updated,
    loopState: terminalLoopState,
    terminationReason: terminalLoopState.terminationReason || terminalSummary,
  });

  const summary = updated.participants
    .map((participant) => `${participant.targetUser.nickname || participant.targetUser.username}: ${participant.state}`)
    .join('; ');
  const resultSummary = parentDigest.completedConclusions.length > 0
    ? `; digest: ${parentDigest.completedConclusions.slice(0, 3).join(' | ')}`
    : '';
  const conflictSummary =
    updated.conflicts.length > 0
      ? `; conflicts: ${updated.conflicts.map((conflict) => `${conflict.type}:${conflict.subjectKey}`).join(', ')}`
      : '';
  const finalReportSummary = `; finalReport: pm/final-report.md; deployment: ${finalReport.deploymentStatus}; risks: ${finalReport.unresolvedRisks.length}`;
  await emitSystemMessage(updated.threadId, `Collaboration ${nextState}: ${summary}${resultSummary}${conflictSummary}${finalReportSummary}`);
  if (updated.workroomThreadId) {
    await emitSystemMessage(updated.workroomThreadId, `工作室结论已回流主线程：Collaboration ${nextState}: ${summary}${resultSummary}${conflictSummary}${finalReportSummary}`);
  }

  const finalUpdated = await loadCollaboration(collaborationId);
  return finalUpdated ? toDto(finalUpdated) : toDto(updated);
}

async function emitParticipantCompletionLog(run: CollaborationRow, participant: ParticipantWithUser, state: CollaborationParticipantState) {
  if (!run.workroomThreadId) {
    return;
  }

  const agentName = participant.targetUser.nickname || participant.targetUser.username;
  const digest = parseJsonObject<AgentResultDigest>(participant.resultDigest) || participant.invocation?.resultDigest || null;
  const lines = [
    `子任务状态：${participant.taskTitle || agentName} -> ${state}`,
    `Agent：${agentName}`,
    participant.errorMessage ? `错误：${participant.errorMessage}` : null,
    digest?.summary ? `结论：${summarizeText(digest.summary, 260)}` : null,
    digest?.openQuestions?.length ? `未决问题：${digest.openQuestions.join('；')}` : null,
  ].filter(Boolean);
  await emitSystemMessage(run.workroomThreadId, lines.join('\n'));
}

async function cancelOutstandingInvocations(runId: string, canceledById: string) {
  const participants = await listCollaborationParticipantsByRunId(runId);
  for (const participant of participants) {
    if (participant.invocationId && participant.state === CollaborationParticipantState.RUNNING) {
      await cancelInvocation(participant.invocationId, canceledById).catch(() => undefined);
      continue;
    }
    if (participant.state === CollaborationParticipantState.PENDING) {
      await persistParticipantState(participant.id, CollaborationParticipantState.CANCELED, 'Collaboration canceled');
    }
  }
}

async function finishFromInvocation(invocationId: string): Promise<void> {
  const invocation = await getInvocation(invocationId);
  if (!invocation?.collaborationId) {
    return;
  }

  const participant = await findCollaborationParticipantByInvocationId(invocationId);
  if (!participant) {
    return;
  }

  const nextState =
    invocation.state === AgentInvocationState.COMPLETED
      ? CollaborationParticipantState.COMPLETED
      : invocation.state === AgentInvocationState.TIMED_OUT
        ? CollaborationParticipantState.TIMED_OUT
        : invocation.state === AgentInvocationState.CANCELED
          ? CollaborationParticipantState.CANCELED
          : CollaborationParticipantState.FAILED;

  let resultDigest: AgentResultDigest | null = null;
  const workspace = await getRunWorkspaceByCollaborationId(invocation.collaborationId);
  if (invocation.state === AgentInvocationState.COMPLETED && invocation.placeholderMessageId) {
    const outputMessage = await prisma.message.findUnique({
      where: { id: invocation.placeholderMessageId },
      include: {
        artifacts: {
          include: { versions: true },
        },
      },
    });
    if (outputMessage) {
      const summary = summarizeAgentOutput(outputMessage.content);
      resultDigest = {
        invocationId: invocation.id,
        agentUserId: invocation.agentUserId,
        participantId: participant.id,
        collaborationId: invocation.collaborationId,
        sourceMessageId: invocation.sourceMessageId,
        providerSessionId: invocation.providerSessionId,
        parentInvocationId: invocation.parentInvocationId,
        rootInvocationId: invocation.rootInvocationId,
        ...summary,
        artifactRefs: outputMessage.artifacts.flatMap((artifact) => {
          const latest = [...artifact.versions].sort((left, right) => right.version - left.version)[0];
          return latest
            ? [{
                artifactId: artifact.id,
                messageId: artifact.messageId,
                kind: artifact.kind,
                title: artifact.title,
                version: latest.version,
                versionId: latest.id,
                sourceMessageId: latest.sourceMessageId,
              }]
            : [];
        }),
        generatedAt: new Date().toISOString(),
      };
      await updateInvocationRow(invocationId, { resultDigest: JSON.stringify(resultDigest) });
    }
    if (workspace && outputMessage) {
      await writeWorkspaceFile({
        workspaceId: workspace.id,
        actorId: invocation.agentUserId,
        agentUserId: invocation.agentUserId,
        invocationId: invocation.id,
        participantId: participant.id,
        messageId: outputMessage.id,
        path: `agents/${invocation.agentUserId}/output-${invocation.id}.md`,
        content: outputMessage.content,
        contentType: 'text/markdown',
        operation: WorkspaceFileOperation.INVOCATION_OUTPUT,
        metadata: {
          state: invocation.state,
          sourceMessageId: invocation.sourceMessageId,
          providerSessionId: invocation.providerSessionId,
        },
        enforcePermission: false,
      });
      for (const artifact of outputMessage.artifacts) {
        await exportArtifactVersionToWorkspace({
          workspaceId: workspace.id,
          actorId: invocation.agentUserId,
          agentUserId: invocation.agentUserId,
          invocationId: invocation.id,
          participantId: participant.id,
          messageId: outputMessage.id,
          artifact,
        });
      }
    }
  }

  await persistParticipantState(participant.id, nextState, invocation.errorMessage);
  if (resultDigest) {
    await updateCollaborationParticipant(participant.id, { resultDigest: JSON.stringify(resultDigest) });
  }
  const latestRunForLog = await loadCollaboration(invocation.collaborationId);
  const latestParticipantForLog = latestRunForLog?.participants.find((item) => item.id === participant.id);
  if (latestRunForLog && latestParticipantForLog) {
    await emitParticipantCompletionLog(latestRunForLog, latestParticipantForLog, nextState);
  }
  const refreshedInvocation = resultDigest ? await getInvocation(invocationId) : invocation;
  const updated = await settleCollaboration(refreshedInvocation?.collaborationId || invocation.collaborationId);
  if (updated) {
    emitCollaborationUpdate(updated);
  }
}

registerInvocationFinalizedHandler((invocation) => finishFromInvocation(invocation.id));

export async function createCollaborationRun(input: CollaborationStartInput): Promise<CollaborationStartResult> {
  const targets = Array.from(new Set(input.targets));
  if (targets.length === 0) {
    throw createCollaborationError('targets is required');
  }
  if (targets.length > 4) {
    throw createCollaborationError('targets.length must be <= 4');
  }

  if (!input.question?.trim()) {
    throw createCollaborationError('question is required');
  }

  if (!input.callbackTo) {
    throw createCollaborationError('callbackTo is required');
  }

  if (!Object.values(CollaborationTriggerType).includes(input.triggerType as CollaborationTriggerType)) {
    throw createCollaborationError('Invalid triggerType');
  }

  const searchEvidenceRefs = normalizeSearchEvidenceRefs(input.searchEvidenceRefs);
  requireEvidenceOverride(input.triggerType, searchEvidenceRefs, input.overrideReason);

  const thread = await prisma.thread.findUnique({
    where: { id: input.threadId },
    include: { members: { include: { user: true } } },
  });
  if (!thread) {
    throw createCollaborationError('Thread not found', 404, 'THREAD_NOT_FOUND');
  }

  const memberIds = new Set(thread.members.map((member: { userId: string }) => member.userId));
  if (!memberIds.has(input.callbackTo)) {
    throw createCollaborationError('callbackTo must be a thread member', 403, 'FORBIDDEN');
  }

  for (const target of targets) {
    if (!memberIds.has(target)) {
      throw createCollaborationError(`Target ${target} is not a thread member`, 403, 'FORBIDDEN');
    }
    const targetUser = await prisma.user.findUnique({ where: { id: target } });
    if (!targetUser || targetUser.type !== 'AGENT') {
      throw createCollaborationError(`Target ${target} is not an agent`, 404, 'TARGET_NOT_FOUND');
    }
  }

  const targetUsers = await prisma.user.findMany({
    where: { id: { in: targets } },
    include: { agentConfig: true },
  });
  const targetById = new Map(
    targetUsers.map((user) => [
      user.id,
      {
        role: user.agentConfig?.role ?? null,
        username: user.username,
        nickname: user.nickname,
      },
    ])
  );
  const tasks = targets.map((targetUserId) => {
    const target = targetById.get(targetUserId);
    if (!target) {
      throw createCollaborationError(`Target ${targetUserId} is not an agent`, 404, 'TARGET_NOT_FOUND');
    }
    return buildTaskMetadata(targetUserId, target, input.question, input.taskMetadata?.[targetUserId]);
  });
  validateTaskGraph(tasks);
  const plan = buildPlan(input.question, tasks);
  const taskByTargetId = new Map(tasks.map((task) => [task.targetAgentId, task]));

  const idempotencyKey = input.idempotencyKey?.trim() || randomUUID();
  const existing = await findCollaborationRunByKey(input.threadId, input.initiatorId, idempotencyKey);
  if (existing) {
    const loaded = await loadCollaboration(existing.id);
    if (!loaded) {
      throw createCollaborationError('Failed to load collaboration');
    }
    return { collaboration: toDto(loaded), created: false };
  }

  const runId = randomUUID();
  const workroomThread = await createWorkroomThread({
    runId,
    parentThreadId: input.threadId,
    initiatorId: input.initiatorId,
    callbackToId: input.callbackTo,
    targets,
    question: input.question,
  });
  const runBrief = buildRunBrief({
    runId,
    threadId: input.threadId,
    workroomThreadId: workroomThread.id,
    question: input.question,
    context: input.context || null,
    tasks,
    loopPolicy: input.loopPolicy,
  });
  let loopState = buildInitialLoopState({
    runId,
    runBrief,
    loopPolicy: input.loopPolicy,
  });
  await insertCollaborationRun({
    id: runId,
    threadId: input.threadId,
    workroomThreadId: workroomThread.id,
    initiatorId: input.initiatorId,
    callbackToId: input.callbackTo,
    question: input.question,
    context: input.context || null,
    plan: null,
    runBrief: JSON.stringify(runBrief),
    loopState: JSON.stringify(loopState),
    finalReport: null,
    handoffDigest: null,
    dispatchStrategy: 'parallel',
    triggerType: input.triggerType,
    searchEvidenceRefs: searchEvidenceRefs.length > 0 ? JSON.stringify(searchEvidenceRefs) : null,
    overrideReason: input.overrideReason || null,
    idempotencyKey,
    timeoutMs: input.timeoutMs ?? null,
    state: CollaborationRunState.RUNNING,
    errorMessage: null,
    canceledById: null,
    createdAt: new Date(),
    startedAt: new Date(),
    finishedAt: null,
    canceledAt: null,
  });
  const workspace = await createRunWorkspace({
    collaborationId: runId,
    threadId: input.threadId,
    workroomThreadId: workroomThread.id,
    createdById: input.initiatorId,
    metadata: {
      question: input.question,
      triggerType: input.triggerType,
    },
  });
  const anchorMessage = await emitSystemMessage(
    workroomThread.id,
    [
      `工作室启动：${input.question}`,
      `主线程：${input.threadId}`,
      `run：${runId}`,
      `workspace：${workspace.relativePath}`,
      `成员：${workroomThread.members.map((member) => member.user.nickname || member.user.username).join('、')}`,
    ].join('\n')
  );
  await emitSystemMessage(input.threadId, `PM 工作室已创建：${workroomThread.name || workroomThread.id}\nrun：${runId}\nworkspace：${workspace.relativePath}\n请从工作记录入口查看任务分派、讨论、失败、冲突和结论。`);
  await writeWorkspaceFile({
    workspaceId: workspace.id,
    actorId: input.initiatorId,
    path: 'pm/run-brief.md',
    content: buildRunBriefDocument(runBrief),
    contentType: 'text/markdown',
    operation: WorkspaceFileOperation.PM_DOCUMENT,
    messageId: anchorMessage.message.id,
    metadata: {
      source: 'collaboration.runBrief',
    },
    enforcePermission: false,
  });
  await writeWorkspaceFile({
    workspaceId: workspace.id,
    actorId: input.initiatorId,
    path: 'pm/plan.md',
    content: buildWorkspacePlanDocument({
      question: input.question,
      threadId: input.threadId,
      runId,
      workroomThreadId: workroomThread.id,
      plan,
      tasks,
    }),
    contentType: 'text/markdown',
    operation: WorkspaceFileOperation.PM_DOCUMENT,
    messageId: anchorMessage.message.id,
    metadata: {
      source: 'collaboration.plan',
    },
    enforcePermission: false,
  });
  const runAfterWorkspace = await loadCollaboration(runId);
  if (runAfterWorkspace) {
    const initialSnapshot = buildLoopSnapshot({
      run: runAfterWorkspace,
      iteration: 1,
      action: input.loopPolicy?.humanGateRequired ? 'WRITE_PROGRESS' : 'START',
      summary: input.loopPolicy?.humanGateRequired
        ? `等待人工确认：${input.loopPolicy.humanGateReason || '调用方要求人工确认'}`
        : 'PM 已生成 run brief、计划和任务文档，准备派发可执行子任务。',
      progressMade: true,
    });
    loopState = appendLoopSnapshot(loopState, initialSnapshot);
    await updateCollaborationRun(runId, {
      loopState: JSON.stringify(loopState),
    });
    await persistPmDocument({
      run: runAfterWorkspace,
      path: 'pm/loop-state.md',
      content: buildLoopStateDocument(loopState),
      source: 'collaboration.loopState',
      messageId: anchorMessage.message.id,
    });
  }
  const baseHandoffDigest = await buildBaseHandoffDigest({
    runId,
    threadId: workroomThread.id,
    parentThreadId: input.threadId,
    question: input.question,
    context: input.context || null,
    plan,
    sourceMessageId: anchorMessage.message.id,
    callbackToId: input.callbackTo,
    triggerUserId: input.initiatorId,
    workspace: buildPmWorkspaceContext({ workspace, agentUserId: input.initiatorId }),
  });
  await updateCollaborationRun(runId, {
    plan,
    handoffDigest: JSON.stringify(baseHandoffDigest),
  });

  if (input.loopPolicy?.humanGateRequired) {
    await emitSystemMessage(
      workroomThread.id,
      `PM 循环进入人工确认闸口：${input.loopPolicy.humanGateReason || '调用方要求人工确认'}\nrun：${runId}\nworkspace：${workspace.relativePath}`
    );
    await emitSystemMessage(
      input.threadId,
      `PM 协作已生成 run brief，但等待人工确认后再派发子任务：${input.loopPolicy.humanGateReason || '调用方要求人工确认'}\nrun：${runId}`
    );
  }

  for (const targetUserId of targets) {
    const task = taskByTargetId.get(targetUserId)!;
    const participantId = randomUUID();
    await insertCollaborationParticipant({
      id: participantId,
      collaborationId: runId,
      targetUserId,
      invocationId: null,
      role: task.role,
      taskTitle: task.taskTitle,
      taskPrompt: task.taskPrompt,
      priority: task.priority,
      dependsOn: task.dependsOn.length > 0 ? JSON.stringify(task.dependsOn) : null,
      handoffDigest: null,
      resultDigest: null,
      state: CollaborationParticipantState.PENDING,
      errorMessage: null,
      createdAt: new Date(),
      startedAt: null,
      finishedAt: null,
    });
    const permission = await grantWorkspacePermission({
      workspaceId: workspace.id,
      agentUserId: targetUserId,
      participantId,
      grantedById: input.initiatorId,
      canRead: true,
      canWrite: true,
      canExecute: task.role === AgentRole.DEV || task.role === AgentRole.QA,
      commandAllowlist: task.role === AgentRole.DEV || task.role === AgentRole.QA ? ['node', 'npm', 'pnpm', 'npx', 'tsc', 'vitest', 'echo'] : [],
    });
    await writeWorkspaceFile({
      workspaceId: workspace.id,
      actorId: input.initiatorId,
      agentUserId: targetUserId,
      participantId,
      path: `tasks/${targetUserId}/task.md`,
      content: buildTaskWorkspaceDocument({
        runId,
        participantId,
        task,
      }),
      contentType: 'text/markdown',
      operation: WorkspaceFileOperation.TASK_DOCUMENT,
      messageId: anchorMessage.message.id,
      metadata: {
        targetAgentId: targetUserId,
        role: task.role,
        permissionId: permission.id,
      },
      enforcePermission: false,
    });

    const invocation = await createInvocationRecord({
      threadId: workroomThread.id,
      agentUserId: targetUserId,
      sourceMessageId: anchorMessage.message.id,
      collaborationId: runId,
      triggerUserId: input.initiatorId,
      depth: 0,
      origin: AgentInvocationOrigin.COLLABORATION,
    });
    const participantHandoffDigest = buildParticipantHandoffDigest({
      baseDigest: baseHandoffDigest,
      participantId,
      targetAgentId: targetUserId,
      task,
      invocationId: invocation.invocation.id,
      providerSessionId: invocation.invocation.providerSessionId,
      rootInvocationId: invocation.invocation.rootInvocationId,
      dependsOn: task.dependsOn,
      workspace: buildWorkspaceContext({ workspace: { ...workspace, permissions: [permission] }, agentUserId: targetUserId }),
    });

    await updateCollaborationParticipant(participantId, {
      invocationId: invocation.invocation.id,
      handoffDigest: JSON.stringify(participantHandoffDigest),
    });
    await updateInvocationRow(invocation.invocation.id, {
      handoffDigest: JSON.stringify(participantHandoffDigest),
    });

    await emitSystemMessage(
      workroomThread.id,
      [
        `任务分派：${task.taskTitle}`,
        `Agent：${targetById.get(targetUserId)?.nickname || targetById.get(targetUserId)?.username || targetUserId}`,
        `角色：${task.role || 'AGENT'}；优先级：${task.priority}`,
        task.dependsOn.length > 0 ? `依赖：${task.dependsOn.join(', ')}` : '依赖：无',
        `任务说明：${task.taskPrompt}`,
        `invocation：${invocation.invocation.id}`,
      ].join('\n')
    );
  }

  if (!input.loopPolicy?.humanGateRequired) {
    await startReadyParticipants(runId);
  }

  const updated = await loadCollaboration(runId);
  if (!updated) {
    throw createCollaborationError('Failed to reload collaboration');
  }

  emitCollaborationUpdate(toDto(updated));

  const effectiveTimeoutMs = input.timeoutMs && input.timeoutMs > 0 ? input.timeoutMs : normalizeLoopPolicy(input.loopPolicy).maxDurationMs;
  if (effectiveTimeoutMs > 0) {
    const timeout = setTimeout(async () => {
      const latest = await loadCollaboration(runId);
      if (!latest) {
        return;
      }
      if (TERMINAL_RUN_STATES.includes(latest.state as CollaborationRunState)) {
        collaborationTimeouts.delete(runId);
        return;
      }

      await cancelOutstandingInvocations(runId, input.initiatorId);
      const latestAfterCancel = await loadCollaboration(runId);
      if (!latestAfterCancel) {
        return;
      }

      await detectConflicts(latestAfterCancel);
      const latestWithConflicts = await loadCollaboration(runId);
      if (!latestWithConflicts) {
        return;
      }
      const participantStates = latestWithConflicts.participants.map((participant) => participant.state);
      const hasSuccess = participantStates.some((state) => state === CollaborationParticipantState.COMPLETED);
      const hasFailure = participantStates.some((state) =>
        [
          CollaborationParticipantState.FAILED,
          CollaborationParticipantState.CANCELED,
          CollaborationParticipantState.TIMED_OUT,
          CollaborationParticipantState.SKIPPED,
        ].includes(state as CollaborationParticipantState)
      );
      const hasOpenConflict = latestWithConflicts.conflicts.some((conflict) => conflict.state === CollaborationConflictState.OPEN);
      const allTerminal = participantStates.every((state) => TERMINAL_PARTICIPANT_STATES.includes(state as CollaborationParticipantState));
      const nextState = hasOpenConflict
        ? CollaborationRunState.CONFLICTED
        : hasSuccess && hasFailure
          ? CollaborationRunState.PARTIAL
          : hasSuccess
            ? CollaborationRunState.COMPLETED
            : hasFailure || allTerminal
              ? CollaborationRunState.FAILED
              : CollaborationRunState.TIMED_OUT;
      const parentDigest = await buildParentContextDigest(latestWithConflicts);
      const timeoutSummary =
        nextState === CollaborationRunState.COMPLETED
          ? '子任务在超时检查前已全部完成，PM 正常收敛。'
          : nextState === CollaborationRunState.TIMED_OUT
          ? '达到协作超时上限，未形成可用完成结果。'
          : nextState === CollaborationRunState.CONFLICTED
            ? '达到协作超时上限且存在开放冲突。'
            : '达到协作超时上限，保留已完成结果并记录部分失败。';
      const timeoutLoopState = await recordPmLoopCheckpoint({
        run: latestWithConflicts,
        action: nextState === CollaborationRunState.CONFLICTED ? 'HANDLE_CONFLICT' : 'HANDLE_FAILURE',
        summary: timeoutSummary,
        forceProgress: true,
        terminalStatus: nextState === CollaborationRunState.COMPLETED ? PmLoopTerminationStatus.NORMAL : PmLoopTerminationStatus.FAILED,
        terminationReason: timeoutSummary,
      });

      await updateCollaborationRun(runId, {
        state: nextState,
        handoffDigest: JSON.stringify(parentDigest),
        finishedAt: new Date(),
        canceledAt: new Date(),
        errorMessage:
          nextState === CollaborationRunState.TIMED_OUT
            ? 'Collaboration timed out'
            : nextState === CollaborationRunState.CONFLICTED
              ? 'Collaboration finished with open conflicts requiring PM resolution'
              : 'Collaboration finished with partial or failed participant results',
      });

      const updatedLatest = await loadCollaboration(runId);
      if (updatedLatest) {
        await persistFinalReportForRun({
          run: updatedLatest,
          loopState: timeoutLoopState,
          terminationReason: timeoutLoopState.terminationReason || timeoutSummary,
        });
        const finalLatest = await loadCollaboration(runId);
        if (finalLatest?.workroomThreadId) {
          await emitSystemMessage(finalLatest.workroomThreadId, `PM 最终报告已写入 workspace：pm/final-report.md\n终止原因：${timeoutSummary}`);
        }
        if (finalLatest) {
          emitCollaborationUpdate(toDto(finalLatest));
          return;
        }
        emitCollaborationUpdate(toDto(updatedLatest));
      }
    }, effectiveTimeoutMs);
    timeout.unref?.();
    collaborationTimeouts.set(runId, timeout);
  }

  await createAuditLog({
    actorId: input.initiatorId,
    action: 'collaboration.create',
    targetType: 'COLLABORATION',
    targetId: runId,
    threadId: input.threadId,
    metadata: {
      targets,
      plan,
      runBrief,
      loopPolicy: normalizeLoopPolicy(input.loopPolicy),
      dispatchStrategy: 'parallel',
      tasks,
      triggerType: input.triggerType,
      searchEvidenceRefs,
      overrideReason: input.overrideReason || null,
    },
  });

  return { collaboration: toDto(updated), created: true };
}

export async function getCollaborationRun(collaborationId: string): Promise<CollaborationRunDTO | null> {
  const collaboration = await loadCollaboration(collaborationId);
  return collaboration ? toDto(collaboration) : null;
}

export async function cancelCollaborationRun(collaborationId: string, canceledById: string): Promise<CollaborationRunDTO | null> {
  const collaboration = await getCollaborationRun(collaborationId);
  if (!collaboration) {
    return null;
  }

  if (TERMINAL_RUN_STATES.includes(collaboration.state)) {
    return collaboration;
  }

  const timeout = collaborationTimeouts.get(collaborationId);
  if (timeout) {
    clearTimeout(timeout);
    collaborationTimeouts.delete(collaborationId);
  }

  await updateCollaborationRun(collaborationId, {
    state: CollaborationRunState.CANCELED,
    canceledById,
    canceledAt: new Date(),
    finishedAt: new Date(),
    errorMessage: 'Collaboration canceled',
  });

  const loadedBeforeReport = await loadCollaboration(collaborationId);
  if (loadedBeforeReport) {
    const cancelLoopState = await recordPmLoopCheckpoint({
      run: loadedBeforeReport,
      action: 'TERMINATE',
      summary: 'PM 受控循环由用户取消，停止补派任务并保留已完成结果。',
      forceProgress: true,
      terminalStatus: PmLoopTerminationStatus.FAILED,
      terminationReason: 'Collaboration canceled by user',
    });
    await persistFinalReportForRun({
      run: loadedBeforeReport,
      loopState: cancelLoopState,
      terminationReason: 'Collaboration canceled by user',
    });
  }

  if (collaboration.workroomThreadId) {
    await emitSystemMessage(collaboration.workroomThreadId, `工作室已取消：run ${collaboration.id}`);
  }

  await cancelOutstandingInvocations(collaborationId, canceledById);

  const latest = await getCollaborationRun(collaborationId);
  if (latest) {
    emitCollaborationUpdate(latest);
  }

  await createAuditLog({
    actorId: canceledById,
    action: 'collaboration.cancel',
    targetType: 'COLLABORATION',
    targetId: collaborationId,
    threadId: collaboration.threadId,
  });

  return latest;
}

export async function listCollaborationsForThread(threadId: string): Promise<CollaborationRunDTO[]> {
  const runs = await listCollaborationRunsByThread(threadId);
  const result: CollaborationRunDTO[] = [];
  for (const run of runs) {
    const loaded = await loadCollaboration(run.id);
    if (loaded) {
      result.push(toDto(loaded));
    }
  }
  return result;
}
