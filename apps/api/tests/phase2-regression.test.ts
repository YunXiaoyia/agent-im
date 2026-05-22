import { beforeAll, describe, expect, it } from 'vitest';
import type { AgentMessage, AgentService, AgentStatus, ChatContext } from '@agent-im/shared';
import {
  ArtifactDeploymentStatus,
  ArtifactKind,
  CollaborationParticipantState,
  CollaborationRunState,
} from '@agent-im/shared';
import { app } from '../src/index';
import { prisma } from '../src/prisma';
import { agentRegistry } from '../src/services/agent-registry';
import { syncArtifactsForMessage } from '../src/services/artifacts';

const server = app;

function uniqueName(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function waitForMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForCondition(predicate: () => Promise<boolean> | boolean, timeoutMs = 10000, intervalMs = 50) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await predicate()) {
      return;
    }
    await waitForMs(intervalMs);
  }
  throw new Error(`Condition not met within ${timeoutMs}ms`);
}

class ControlledAgentService implements AgentService {
  private status: AgentStatus = { state: 'idle' };
  public contexts: ChatContext[] = [];

  constructor(
    private readonly options: {
      text?: string;
      delayMs?: number;
      fail?: boolean;
    }
  ) {}

  async *invoke(context: ChatContext): AsyncIterable<AgentMessage> {
    this.status = { state: 'busy' };
    this.contexts.push(context);
    try {
      await waitForMs(this.options.delayMs ?? 20);
      if (this.options.fail) {
        throw new Error('phase2 controlled failure');
      }
      if (this.options.text) {
        yield { type: 'text', content: this.options.text };
      }
      yield { type: 'done' };
    } finally {
      this.status = { state: 'idle' };
    }
  }

  getStatus(): AgentStatus {
    return this.status;
  }
}

async function registerAndLogin(prefix: string) {
  const username = uniqueName(prefix);
  const register = await server.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: 'testpass', nickname: username },
  });
  expect(register.statusCode).toBe(200);

  const login = await server.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: 'testpass' },
  });
  expect(login.statusCode).toBe(200);

  const token = JSON.parse(login.payload).token as string;
  const me = await server.inject({
    method: 'GET',
    url: '/api/auth/me',
    headers: { authorization: `Bearer ${token}` },
  });
  expect(me.statusCode).toBe(200);

  return { token, userId: JSON.parse(me.payload).user.id as string };
}

async function createTestAgent(role: string, service: AgentService) {
  const username = uniqueName(`phase2_${role.toLowerCase()}`);
  const user = await prisma.user.create({
    data: {
      username,
      password: null,
      nickname: `${role} Regression Agent`,
      type: 'AGENT',
      status: 'OFFLINE',
    },
  });
  await prisma.agentConfig.create({
    data: {
      userId: user.id,
      role,
      provider: 'mock',
      model: 'mock',
      systemPrompt: `Phase 2 regression ${role} agent.`,
    },
  });
  agentRegistry.register(user.id, service, {
    provider: 'mock',
    model: 'mock',
    adapterId: 'mock-agent',
    runtime: 'mock',
    fallbackUsed: false,
    capabilities: {
      invocation: true,
      stream: true,
      session: true,
      tools: true,
      cancel: true,
      fallback: true,
      safety: false,
      collaboration: true,
      models: ['mock'],
      protocol: 'agent-im-runtime',
    },
  });
  return user;
}

async function createGroupThread(token: string, memberIds: string[], name = uniqueName('phase2_thread')) {
  const threadRes = await server.inject({
    method: 'POST',
    url: '/api/threads',
    headers: { authorization: `Bearer ${token}` },
    payload: { type: 'GROUP', name, memberIds },
  });
  expect(threadRes.statusCode).toBe(201);
  return JSON.parse(threadRes.payload).thread.id as string;
}

async function getCollaboration(token: string, collaborationId: string) {
  const res = await server.inject({
    method: 'GET',
    url: `/api/collaborations/${collaborationId}`,
    headers: { authorization: `Bearer ${token}` },
  });
  expect(res.statusCode).toBe(200);
  return JSON.parse(res.payload).collaboration as any;
}

async function waitForCollaborationState(
  token: string,
  collaborationId: string,
  states: CollaborationRunState[]
) {
  await waitForCondition(async () => {
    const collaboration = await getCollaboration(token, collaborationId);
    return states.includes(collaboration.state);
  });
  return getCollaboration(token, collaborationId);
}

function phase2ArtifactOutput() {
  return [
    '已完成结论：登录页闭环产物已生成，可供 PM 预览、编辑和部署。',
    '未决问题：需要用户确认正式发布域名。',
    '',
    '```artifact web title="Phase2 登录页网页"',
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head><meta charset="utf-8"><title>Phase2 登录页网页</title></head>',
    '<body><main><h1>Phase2 登录页</h1><button>进入工作区</button></main></body>',
    '</html>',
    '```',
    '',
    '```artifact document title="Phase2 登录说明"',
    '# Phase2 登录说明',
    '',
    '- 用户输入用户名和密码。',
    '- 登录成功进入 Agent 工作区。',
    '- 登录失败保留用户名并显示错误。',
    '```',
    '',
    '```artifact code title="Phase2 登录代码" language="tsx"',
    JSON.stringify(
      {
        files: [
          {
            path: 'src/LoginForm.tsx',
            language: 'tsx',
            content: 'export function LoginForm() { return <button>进入工作区</button>; }',
          },
          {
            path: 'src/LoginForm.test.tsx',
            language: 'tsx',
            content: "import { expect, it } from 'vitest'; it('renders', () => expect(true).toBe(true));",
          },
        ],
      },
      null,
      2
    ),
    '```',
  ].join('\n');
}

describe('T19 Phase 2 end-to-end regression', () => {
  beforeAll(async () => {
    await server.ready();
  });

  it('runs PM fan-out, context handoff, artifact edit, deployment, and final PM backflow in one successful chain', async () => {
    const { token, userId } = await registerAndLogin('phase2_success_user');
    const architectService = new ControlledAgentService({
      text: '已完成结论：架构拆分完成，登录页可作为独立 artifact 发布。\n未决问题：需要确认审计保留期。',
      delayMs: 30,
    });
    const devService = new ControlledAgentService({ text: phase2ArtifactOutput(), delayMs: 30 });
    const qaService = new ControlledAgentService({
      text: '已完成结论：QA 验收通过，覆盖登录成功、失败、artifact 版本和部署入口。',
      delayMs: 30,
    });
    const designerService = new ControlledAgentService({
      text: '已完成结论：设计规范确认，页面层级和按钮状态可交付。',
      delayMs: 30,
    });

    const architectAgent = await createTestAgent('ARCHITECT', architectService);
    const devAgent = await createTestAgent('DEV', devService);
    const qaAgent = await createTestAgent('QA', qaService);
    const designerAgent = await createTestAgent('DESIGNER', designerService);

    const threadId = await createGroupThread(token, [
      architectAgent.id,
      devAgent.id,
      qaAgent.id,
      designerAgent.id,
    ]);
    const priorMessage = await prisma.message.create({
      data: {
        threadId,
        senderId: devAgent.id,
        content: [
          '前序 Agent 已产生登录页调研文档。',
          '```artifact document title="前序登录页调研"',
          '# 前序登录页调研',
          '- 用户希望保留用户名。',
          '```',
        ].join('\n'),
        type: 'TEXT',
      },
    });
    await syncArtifactsForMessage({
      threadId,
      messageId: priorMessage.id,
      createdById: devAgent.id,
      content: priorMessage.content,
    });

    const startRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        targets: [architectAgent.id, devAgent.id, qaAgent.id, designerAgent.id],
        question: '请 PM 拆解并交付一个可预览、可编辑、可部署的登录页闭环。',
        context: '沿用前序登录页调研，子 Agent 不要要求用户重复背景。',
        callbackTo: userId,
        triggerType: 'manual',
        taskMetadata: {
          [architectAgent.id]: {
            role: 'ARCHITECT',
            taskTitle: '登录页架构拆解',
            taskPrompt: '基于前序调研拆解状态、接口、风险和交付边界。',
            priority: 'HIGH',
          },
          [devAgent.id]: {
            role: 'DEV',
            taskTitle: '登录页 artifact 实现',
            taskPrompt: '基于调研生成网页、文档、代码三类 artifact。',
            priority: 'HIGH',
          },
          [qaAgent.id]: {
            role: 'QA',
            taskTitle: '登录页验收',
            taskPrompt: '基于交付物输出验收结论和风险。',
            priority: 'NORMAL',
          },
          [designerAgent.id]: {
            role: 'DESIGNER',
            taskTitle: '登录页设计确认',
            taskPrompt: '确认页面布局、交互状态和视觉层级。',
            priority: 'LOW',
          },
        },
      },
    });
    expect(startRes.statusCode).toBe(201);
    const started = JSON.parse(startRes.payload).collaboration;
    expect(started.dispatchStrategy).toBe('parallel');
    expect(started.plan).toContain('fan-out / fan-in');
    expect(started.handoffDigest.artifactRefs.some((artifact: any) => artifact.title === '前序登录页调研')).toBe(true);

    await waitForCollaborationState(token, started.id, [CollaborationRunState.COMPLETED]);
    await waitForCondition(async () => {
      const latest = await getCollaboration(token, started.id);
      return latest.state === CollaborationRunState.COMPLETED && Boolean(latest.finalReport);
    });
    const completed = await getCollaboration(token, started.id);
    expect(completed.state).toBe(CollaborationRunState.COMPLETED);
    expect(completed.workroomThreadId).toBeTruthy();
    expect(completed.participants).toHaveLength(4);
    expect(completed.participants.every((participant: any) => participant.state === CollaborationParticipantState.COMPLETED)).toBe(true);
    expect(completed.finalReport.status).toBe('NORMAL');
    expect(completed.finalReport.testResults.join('\n')).toContain('QA 验收通过');

    const startedTimes = completed.participants.map((participant: any) => new Date(participant.startedAt).getTime());
    expect(Math.max(...startedTimes) - Math.min(...startedTimes)).toBeLessThan(300);
    expect(
      completed.participants.every((participant: any) => /^ps_[a-f0-9]{24}$/.test(participant.invocation.providerSessionId))
    ).toBe(true);
    expect(
      completed.participants.every((participant: any) => participant.handoffDigest.sourceMessageId === participant.invocation.sourceMessageId)
    ).toBe(true);

    expect(devService.contexts[0].handoffDigest?.summary).toContain('前序登录页调研');
    expect(devService.contexts[0].handoffDigest?.artifactRefs.some((artifact) => artifact.title === '前序登录页调研')).toBe(true);
    expect(devService.contexts[0].sourceMessageId).toBeDefined();
    expect(devService.contexts[0].providerSessionId).toMatch(/^ps_[a-f0-9]{24}$/);

    const workroomMessagesRes = await server.inject({
      method: 'GET',
      url: `/api/threads/${completed.workroomThreadId}/messages?limit=50`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(workroomMessagesRes.statusCode).toBe(200);
    const workroomMessages = JSON.parse(workroomMessagesRes.payload).messages as any[];
    const devMessage = workroomMessages.find((message) => message.senderId === devAgent.id && message.artifacts?.length === 3);
    expect(devMessage).toBeDefined();
    expect(devMessage.artifacts.map((artifact: any) => artifact.kind).sort()).toEqual([
      ArtifactKind.CODE,
      ArtifactKind.DOCUMENT,
      ArtifactKind.WEB,
    ]);

    const webArtifact = devMessage.artifacts.find((artifact: any) => artifact.kind === ArtifactKind.WEB);
    const editedContent = `${webArtifact.latestVersion.content}\n<section id="phase2-edited">Phase2 edited deployment</section>`;
    const editRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${completed.workroomThreadId}/artifacts/${webArtifact.id}/versions`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: 'Phase2 登录页网页 v2',
        content: editedContent,
        contentType: 'text/html',
        metadata: { regression: 'T19' },
      },
    });
    expect(editRes.statusCode).toBe(201);
    const editedArtifact = JSON.parse(editRes.payload).artifact;
    expect(editedArtifact.versionCount).toBe(2);
    expect(editedArtifact.latestVersion.sourceMessageId).toBeNull();
    expect(editedArtifact.latestVersion.content).toContain('phase2-edited');

    const deployRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${completed.workroomThreadId}/artifacts/${webArtifact.id}/deployments`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        versionId: editedArtifact.latestVersion.id,
        metadata: { regression: 'T19-success-chain' },
      },
    });
    expect(deployRes.statusCode).toBe(201);
    const deployed = JSON.parse(deployRes.payload);
    expect(deployed.deployment.status).toBe(ArtifactDeploymentStatus.SUCCEEDED);
    expect(deployed.deployment.previewUrl).toContain(`/artifacts/${webArtifact.id}/deployments/`);
    expect(deployed.artifact.deployments[0].id).toBe(deployed.deployment.id);

    const previewRes = await server.inject({
      method: 'GET',
      url: deployed.deployment.previewUrl,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(previewRes.statusCode).toBe(200);
    expect(previewRes.payload).toContain('Phase2 edited deployment');

    const detailRes = await server.inject({
      method: 'GET',
      url: `/api/threads/${completed.workroomThreadId}/artifacts/${webArtifact.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(detailRes.statusCode).toBe(200);
    const detail = JSON.parse(detailRes.payload).artifact;
    expect(detail.deployments.some((deployment: any) => deployment.id === deployed.deployment.id)).toBe(true);
    expect(detail.versions).toHaveLength(2);

    const originalMessage = await prisma.message.findUnique({ where: { id: devMessage.id } });
    expect(originalMessage?.content).toContain('```artifact web');
    expect(originalMessage?.content).not.toContain('phase2-edited');

    const mainSummary = await prisma.message.findFirst({
      where: { threadId, type: 'SYSTEM', content: { contains: 'Collaboration COMPLETED' } },
      orderBy: { createdAt: 'desc' },
    });
    expect(mainSummary?.content).toContain('finalReport: pm/final-report.md');
    const workroomBackflow = await prisma.message.findFirst({
      where: { threadId: completed.workroomThreadId, type: 'SYSTEM', content: { contains: '工作室结论已回流主线程' } },
      orderBy: { createdAt: 'desc' },
    });
    expect(workroomBackflow?.content).toContain('Collaboration COMPLETED');
  });

  it('keeps completed results and marks blocked dependents when one child task fails', async () => {
    const { token, userId } = await registerAndLogin('phase2_partial_user');
    const architectService = new ControlledAgentService({
      text: '已完成结论：架构侧交付可保留用于降级回流。',
      delayMs: 20,
    });
    const devService = new ControlledAgentService({ fail: true, delayMs: 20 });
    const qaService = new ControlledAgentService({
      text: '已完成结论：QA 不应在 DEV 失败前启动。',
      delayMs: 20,
    });

    const architectAgent = await createTestAgent('ARCHITECT', architectService);
    const devAgent = await createTestAgent('DEV', devService);
    const qaAgent = await createTestAgent('QA', qaService);
    const threadId = await createGroupThread(token, [architectAgent.id, devAgent.id, qaAgent.id]);

    const startRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/collaborations`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        targets: [architectAgent.id, devAgent.id, qaAgent.id],
        question: '验证失败降级时保留可用架构结果。',
        callbackTo: userId,
        triggerType: 'manual',
        taskMetadata: {
          [architectAgent.id]: {
            role: 'ARCHITECT',
            taskTitle: '输出可保留架构结论',
            taskPrompt: '先给出可回流的架构结论。',
            priority: 'HIGH',
          },
          [devAgent.id]: {
            role: 'DEV',
            taskTitle: '模拟实现失败',
            taskPrompt: '该任务用于触发稳定失败。',
            priority: 'NORMAL',
          },
          [qaAgent.id]: {
            role: 'QA',
            taskTitle: '依赖 DEV 的验收',
            taskPrompt: 'DEV 失败后应被跳过。',
            priority: 'LOW',
            dependsOn: [devAgent.id],
          },
        },
      },
    });
    expect(startRes.statusCode).toBe(201);
    const started = JSON.parse(startRes.payload).collaboration;

    await waitForCollaborationState(token, started.id, [CollaborationRunState.PARTIAL]);
    await waitForCondition(async () => {
      const latest = await getCollaboration(token, started.id);
      return latest.state === CollaborationRunState.PARTIAL && Boolean(latest.finalReport);
    });
    const partial = await getCollaboration(token, started.id);
    expect(partial.state).toBe(CollaborationRunState.PARTIAL);
    const architect = partial.participants.find((participant: any) => participant.targetUserId === architectAgent.id);
    const dev = partial.participants.find((participant: any) => participant.targetUserId === devAgent.id);
    const qa = partial.participants.find((participant: any) => participant.targetUserId === qaAgent.id);
    expect(architect.state).toBe(CollaborationParticipantState.COMPLETED);
    expect(architect.resultDigest.summary).toContain('架构侧交付可保留');
    expect(dev.state).toBe(CollaborationParticipantState.FAILED);
    expect(dev.invocation.errorMessage).toContain('phase2 controlled failure');
    expect(qa.state).toBe(CollaborationParticipantState.SKIPPED);
    expect(qaService.contexts).toHaveLength(0);
    expect(partial.handoffDigest.completedConclusions.join('\n')).toContain('架构侧交付可保留');
    expect(partial.finalReport.status).toBe('FAILED');
    expect(partial.finalReport.failedItems.join('\n')).toContain('模拟实现失败');

    const summaryMessage = await prisma.message.findFirst({
      where: { threadId, type: 'SYSTEM', content: { contains: 'Collaboration PARTIAL' } },
      orderBy: { createdAt: 'desc' },
    });
    expect(summaryMessage?.content).toContain('Collaboration PARTIAL');
    expect(summaryMessage?.content).toContain('finalReport: pm/final-report.md');
  });
});
