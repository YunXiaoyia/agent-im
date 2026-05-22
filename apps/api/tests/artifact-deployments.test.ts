import { beforeAll, describe, expect, it } from 'vitest';
import { ArtifactDeploymentStatus } from '@agent-im/shared';
import { app } from '../src/index';
import { prisma } from '../src/prisma';

const server = app;

async function loginAlice() {
  const res = await server.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'alice', password: 'password' },
  });
  expect(res.statusCode).toBe(200);
  return JSON.parse(res.payload).token as string;
}

async function createWebArtifact(token: string, suffix: string) {
  const agentRes = await server.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { authorization: `Bearer ${token}` },
    payload: {
      username: `deploy_mock_${suffix}_${Date.now()}`,
      nickname: 'Deploy Mock Agent',
      role: 'DEV',
      provider: 'mock',
      model: 'mock',
    },
  });
  expect(agentRes.statusCode).toBe(201);
  const agent = JSON.parse(agentRes.payload).agent;

  const threadRes = await server.inject({
    method: 'POST',
    url: '/api/threads',
    headers: { authorization: `Bearer ${token}` },
    payload: { type: 'GROUP', name: `artifact-deploy-${suffix}-${Date.now()}`, memberIds: [agent.id] },
  });
  expect(threadRes.statusCode).toBe(201);
  const threadId = JSON.parse(threadRes.payload).thread.id as string;

  const sendRes = await server.inject({
    method: 'POST',
    url: `/api/threads/${threadId}/messages`,
    headers: { authorization: `Bearer ${token}` },
    payload: {
      content: `@${agent.username} 请生成网页、文档、代码三个 artifact 产物用于部署`,
      mentions: [agent.id],
      clientRequestId: `artifact-deploy-${suffix}-${Date.now()}`,
    },
  });
  expect(sendRes.statusCode).toBe(201);
  const { invocationIds } = JSON.parse(sendRes.payload);
  expect(invocationIds).toHaveLength(1);

  await waitForCondition(async () => {
    const rows = await prisma.$queryRaw<Array<{ state: string }>>`
      SELECT state FROM agent_invocations WHERE id = ${invocationIds[0]}
    `;
    return rows[0]?.state === 'COMPLETED';
  });

  const messagesRes = await server.inject({
    method: 'GET',
    url: `/api/threads/${threadId}/messages?limit=10`,
    headers: { authorization: `Bearer ${token}` },
  });
  expect(messagesRes.statusCode).toBe(200);
  const messages = JSON.parse(messagesRes.payload).messages as any[];
  const agentMessage = messages.find((message) => message.senderId === agent.id && message.artifacts?.length === 3);
  expect(agentMessage).toBeDefined();

  const webArtifact = agentMessage.artifacts.find((artifact: any) => artifact.kind === 'WEB');
  expect(webArtifact).toBeDefined();

  return { threadId, artifact: webArtifact };
}

function waitForMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForCondition(predicate: () => Promise<boolean> | boolean, timeoutMs = 5000, intervalMs = 50) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await predicate()) {
      return;
    }
    await waitForMs(intervalMs);
  }
  throw new Error(`Condition not met within ${timeoutMs}ms`);
}

describe('T16 artifact deployment and publish status', () => {
  let token: string;

  beforeAll(async () => {
    token = await loginAlice();
  });

  it('deploys an edited artifact version and returns stable preview and published endpoints', async () => {
    const { threadId, artifact } = await createWebArtifact(token, 'success');

    const editRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/artifacts/${artifact.id}/versions`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: '可发布登录页 v2',
        content: `${artifact.latestVersion.content}\n<section id="published-marker">Published T16</section>`,
        contentType: 'text/html',
        metadata: { editedForDeployment: true },
      },
    });
    expect(editRes.statusCode).toBe(201);
    const edited = JSON.parse(editRes.payload).artifact;

    const deployRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/artifacts/${artifact.id}/deployments`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        versionId: edited.latestVersion.id,
        metadata: { release: 't16-success' },
      },
    });
    expect(deployRes.statusCode).toBe(201);
    const deployBody = JSON.parse(deployRes.payload);
    expect(deployBody.deployment.status).toBe(ArtifactDeploymentStatus.SUCCEEDED);
    expect(deployBody.deployment.versionId).toBe(edited.latestVersion.id);
    expect(deployBody.deployment.previewUrl).toContain(`/artifacts/${artifact.id}/deployments/`);
    expect(deployBody.deployment.publishedUrl).toContain(`/artifacts/${artifact.id}/deployments/`);
    expect(deployBody.deployment.metadata.stateTransitions).toEqual([
      ArtifactDeploymentStatus.PENDING,
      ArtifactDeploymentStatus.RUNNING,
      ArtifactDeploymentStatus.SUCCEEDED,
    ]);
    expect(deployBody.artifact.deployments[0].id).toBe(deployBody.deployment.id);

    const previewRes = await server.inject({
      method: 'GET',
      url: deployBody.deployment.previewUrl,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(previewRes.statusCode).toBe(200);
    expect(previewRes.headers['content-type']).toContain('text/html');
    expect(previewRes.payload).toContain('Published T16');

    const auditRows = await prisma.$queryRaw<Array<{ success: boolean; metadata: string | null }>>`
      SELECT success, metadata
      FROM audit_logs
      WHERE action = 'artifact.deployment.create'
        AND targetId = ${deployBody.deployment.id}
      ORDER BY createdAt DESC
    `;
    expect(auditRows[0]?.success).toBe(true);
    expect(auditRows[0]?.metadata).toContain(ArtifactDeploymentStatus.SUCCEEDED);
  });

  it('records failed deployments without mutating artifact versions and allows redeploy', async () => {
    const { threadId, artifact } = await createWebArtifact(token, 'failure');

    const editRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/artifacts/${artifact.id}/versions`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: '失败部署登录页',
        content: `${artifact.latestVersion.content}\n[[deploy:fail]]`,
        contentType: 'text/html',
      },
    });
    expect(editRes.statusCode).toBe(201);
    const edited = JSON.parse(editRes.payload).artifact;
    const versionCountBeforeDeploy = edited.versionCount;

    const failedDeployRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/artifacts/${artifact.id}/deployments`,
      headers: { authorization: `Bearer ${token}` },
      payload: { versionId: edited.latestVersion.id },
    });
    expect(failedDeployRes.statusCode).toBe(201);
    const failedBody = JSON.parse(failedDeployRes.payload);
    expect(failedBody.deployment.status).toBe(ArtifactDeploymentStatus.FAILED);
    expect(failedBody.deployment.errorMessage).toContain('[[deploy:fail]]');
    expect(failedBody.artifact.versionCount).toBe(versionCountBeforeDeploy);
    expect(failedBody.artifact.latestVersion.content).toContain('[[deploy:fail]]');

    const previewRes = await server.inject({
      method: 'GET',
      url: `/api/threads/${threadId}/artifacts/${artifact.id}/deployments/${failedBody.deployment.id}/preview`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(previewRes.statusCode).toBe(409);

    const repairedRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/artifacts/${artifact.id}/versions`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: '修复后登录页',
        content: artifact.latestVersion.content,
        contentType: 'text/html',
      },
    });
    expect(repairedRes.statusCode).toBe(201);
    const repaired = JSON.parse(repairedRes.payload).artifact;

    const redeployRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/artifacts/${artifact.id}/deployments`,
      headers: { authorization: `Bearer ${token}` },
      payload: { versionId: repaired.latestVersion.id },
    });
    expect(redeployRes.statusCode).toBe(201);
    const redeployBody = JSON.parse(redeployRes.payload);
    expect(redeployBody.deployment.status).toBe(ArtifactDeploymentStatus.SUCCEEDED);
    expect(redeployBody.artifact.deployments.some((item: any) => item.status === ArtifactDeploymentStatus.FAILED)).toBe(true);
    expect(redeployBody.artifact.deployments.some((item: any) => item.status === ArtifactDeploymentStatus.SUCCEEDED)).toBe(true);

    const auditRows = await prisma.$queryRaw<Array<{ success: boolean; metadata: string | null }>>`
      SELECT success, metadata
      FROM audit_logs
      WHERE action = 'artifact.deployment.create'
        AND threadId = ${threadId}
      ORDER BY createdAt DESC
    `;
    expect(auditRows.some((row) => row.success === false && row.metadata?.includes(ArtifactDeploymentStatus.FAILED))).toBe(true);
    expect(auditRows.some((row) => row.success === true && row.metadata?.includes(ArtifactDeploymentStatus.SUCCEEDED))).toBe(true);
  });
});
