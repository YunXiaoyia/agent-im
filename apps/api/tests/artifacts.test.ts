import { beforeAll, describe, expect, it } from 'vitest';
import { ArtifactKind } from '@agent-im/shared';
import { app } from '../src/index';
import { prisma } from '../src/prisma';
import { extractArtifactsFromContent } from '../src/services/artifacts';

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

describe('T15 inline artifacts', () => {
  let token: string;

  beforeAll(async () => {
    token = await loginAlice();
  });

  it('extracts web, document, and code artifact fences from agent output', () => {
    const artifacts = extractArtifactsFromContent([
      '```artifact web title="Web Demo"',
      '<h1>Hello</h1>',
      '```',
      '```artifact document title="Doc Demo"',
      '# Hello',
      '```',
      '```artifact code title="Code Demo" language="ts"',
      '{"files":[{"path":"index.ts","content":"export {};"}]}',
      '```',
    ].join('\n'));

    expect(artifacts.map((artifact) => artifact.kind)).toEqual([
      ArtifactKind.WEB,
      ArtifactKind.DOCUMENT,
      ArtifactKind.CODE,
    ]);
    expect(artifacts[2].metadata.language).toBe('ts');
  });

  it('creates inline artifacts from MockAgent replies and edits them as new versions', async () => {
    const createAgentRes = await server.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        username: `artifact_mock_${Date.now()}`,
        nickname: 'Artifact Mock Agent',
        role: 'DEV',
        provider: 'mock',
        model: 'mock',
      },
    });
    expect(createAgentRes.statusCode).toBe(201);
    const agent = JSON.parse(createAgentRes.payload).agent;

    const threadRes = await server.inject({
      method: 'POST',
      url: '/api/threads',
      headers: { authorization: `Bearer ${token}` },
      payload: { type: 'GROUP', name: `artifact-${Date.now()}`, memberIds: [agent.id] },
    });
    expect(threadRes.statusCode).toBe(201);
    const threadId = JSON.parse(threadRes.payload).thread.id as string;

    const sendRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/messages`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        content: `@${agent.username} 请生成网页、文档、代码三个 artifact 产物用于预览`,
        mentions: [agent.id],
        clientRequestId: `artifact-${Date.now()}`,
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

    const kinds = agentMessage.artifacts.map((artifact: any) => artifact.kind).sort();
    expect(kinds).toEqual([ArtifactKind.CODE, ArtifactKind.DOCUMENT, ArtifactKind.WEB]);

    const webArtifact = agentMessage.artifacts.find((artifact: any) => artifact.kind === ArtifactKind.WEB);
    expect(webArtifact.latestVersion.content).toContain('<!doctype html>');
    expect(webArtifact.versionCount).toBe(1);

    const detailRes = await server.inject({
      method: 'GET',
      url: `/api/threads/${threadId}/artifacts/${webArtifact.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(detailRes.statusCode).toBe(200);
    const detail = JSON.parse(detailRes.payload).artifact;
    expect(detail.versions).toHaveLength(1);
    expect(detail.versions[0].sourceMessageId).toBe(agentMessage.id);

    const editRes = await server.inject({
      method: 'POST',
      url: `/api/threads/${threadId}/artifacts/${webArtifact.id}/versions`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: '登录页网页原型 v2',
        content: `${webArtifact.latestVersion.content}\n<!-- edited in T15 -->`,
        contentType: 'text/html',
        metadata: { editedFrom: 'test' },
      },
    });
    expect(editRes.statusCode).toBe(201);
    const edited = JSON.parse(editRes.payload).artifact;
    expect(edited.versionCount).toBe(2);
    expect(edited.latestVersion.version).toBe(2);
    expect(edited.latestVersion.sourceMessageId).toBeNull();
    expect(edited.latestVersion.content).toContain('edited in T15');

    const originalMessage = await prisma.message.findUnique({ where: { id: agentMessage.id } });
    expect(originalMessage?.content).toContain('```artifact web');
    expect(originalMessage?.content).not.toContain('edited in T15');
  });
});
