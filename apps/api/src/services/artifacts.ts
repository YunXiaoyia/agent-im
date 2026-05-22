import {
  ArtifactDeploymentDTO,
  ArtifactDeploymentStatus,
  ArtifactDTO,
  ArtifactKind,
  ArtifactSummaryDTO,
  ArtifactVersionDTO,
} from '@agent-im/shared';
import { randomUUID } from 'crypto';
import { prisma } from '../prisma';

const artifactFenceRegex = /```artifact\s+([a-zA-Z]+)\s*([\s\S]*?)\n([\s\S]*?)```/g;

type ArtifactRow = {
  id: string;
  threadId: string;
  messageId: string;
  kind: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
  versions: ArtifactVersionRow[];
  deployments?: ArtifactDeploymentRow[];
};

type ArtifactVersionRow = {
  id: string;
  artifactId: string;
  version: number;
  title: string;
  content: string;
  contentType: string;
  metadata: string | null;
  sourceMessageId: string | null;
  createdById: string;
  createdAt: Date;
};

type ArtifactDeploymentRow = {
  id: string;
  artifactId: string;
  versionId: string;
  threadId: string;
  actorId: string;
  status: string;
  previewUrl: string | null;
  publishedUrl: string | null;
  errorMessage: string | null;
  metadata: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export interface ExtractedArtifact {
  kind: ArtifactKind;
  title: string;
  content: string;
  contentType: string;
  metadata: Record<string, unknown>;
}

function parseMetadata(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function stringifyMetadata(value: Record<string, unknown> | null | undefined): string | null {
  if (!value || Object.keys(value).length === 0) return null;
  return JSON.stringify(value);
}

function normalizeKind(rawKind: string): ArtifactKind | null {
  const kind = rawKind.trim().toLowerCase();
  if (['web', 'html', 'page'].includes(kind)) return ArtifactKind.WEB;
  if (['document', 'doc', 'markdown', 'md'].includes(kind)) return ArtifactKind.DOCUMENT;
  if (['code', 'files', 'source'].includes(kind)) return ArtifactKind.CODE;
  return null;
}

function defaultContentType(kind: ArtifactKind) {
  switch (kind) {
    case ArtifactKind.WEB:
      return 'text/html';
    case ArtifactKind.DOCUMENT:
      return 'text/markdown';
    case ArtifactKind.CODE:
      return 'application/vnd.agent-im.code+json';
    default:
      return 'text/plain';
  }
}

function defaultTitle(kind: ArtifactKind, index: number) {
  switch (kind) {
    case ArtifactKind.WEB:
      return `网页产物 ${index}`;
    case ArtifactKind.DOCUMENT:
      return `文档产物 ${index}`;
    case ArtifactKind.CODE:
      return `代码产物 ${index}`;
    default:
      return `产物 ${index}`;
  }
}

function parseFenceHeader(header: string, kind: ArtifactKind, index: number) {
  const metadata: Record<string, unknown> = {};
  const trimmed = header.trim();
  if (!trimmed) {
    return { title: defaultTitle(kind, index), metadata };
  }

  const keyValuePattern = /([a-zA-Z][a-zA-Z0-9_-]*)=(?:"([^"]*)"|'([^']*)'|([^"\s]+))/g;
  const consumedRanges: Array<[number, number]> = [];
  let title = '';
  let match: RegExpExecArray | null;
  while ((match = keyValuePattern.exec(trimmed)) !== null) {
    consumedRanges.push([match.index, match.index + match[0].length]);
    const key = match[1];
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    if (key === 'title') {
      title = value;
    } else {
      metadata[key] = value;
    }
  }

  if (!title) {
    let freeText = trimmed;
    for (const [start, end] of consumedRanges.reverse()) {
      freeText = `${freeText.slice(0, start)} ${freeText.slice(end)}`;
    }
    title = freeText.trim();
  }

  return {
    title: title || defaultTitle(kind, index),
    metadata,
  };
}

export function extractArtifactsFromContent(content: string): ExtractedArtifact[] {
  const artifacts: ExtractedArtifact[] = [];
  let match: RegExpExecArray | null;

  while ((match = artifactFenceRegex.exec(content)) !== null) {
    const kind = normalizeKind(match[1]);
    if (!kind) {
      continue;
    }

    const header = parseFenceHeader(match[2] || '', kind, artifacts.length + 1);
    const body = (match[3] || '').trim();
    if (!body) {
      continue;
    }

    artifacts.push({
      kind,
      title: header.title,
      content: body,
      contentType: String(header.metadata.contentType || defaultContentType(kind)),
      metadata: header.metadata,
    });
  }

  return artifacts;
}

export function buildArtifactVersionDto(version: ArtifactVersionRow): ArtifactVersionDTO {
  return {
    id: version.id,
    artifactId: version.artifactId,
    version: version.version,
    title: version.title,
    content: version.content,
    contentType: version.contentType,
    metadata: parseMetadata(version.metadata),
    sourceMessageId: version.sourceMessageId,
    createdById: version.createdById,
    createdAt: version.createdAt.toISOString(),
  };
}

export function buildArtifactDeploymentDto(deployment: ArtifactDeploymentRow): ArtifactDeploymentDTO {
  return {
    id: deployment.id,
    artifactId: deployment.artifactId,
    versionId: deployment.versionId,
    threadId: deployment.threadId,
    actorId: deployment.actorId,
    status: deployment.status as ArtifactDeploymentStatus,
    previewUrl: deployment.previewUrl,
    publishedUrl: deployment.publishedUrl,
    errorMessage: deployment.errorMessage,
    metadata: parseMetadata(deployment.metadata),
    createdAt: deployment.createdAt.toISOString(),
    updatedAt: deployment.updatedAt.toISOString(),
  };
}

export function buildArtifactSummaryDto(artifact: ArtifactRow): ArtifactSummaryDTO {
  const versions = [...artifact.versions].sort((a, b) => b.version - a.version);
  const latestVersion = versions[0];
  if (!latestVersion) {
    throw new Error(`Artifact ${artifact.id} has no versions`);
  }

  return {
    id: artifact.id,
    threadId: artifact.threadId,
    messageId: artifact.messageId,
    kind: artifact.kind as ArtifactKind,
    title: artifact.title,
    latestVersion: buildArtifactVersionDto(latestVersion),
    versionCount: artifact.versions.length,
    createdAt: artifact.createdAt.toISOString(),
    updatedAt: artifact.updatedAt.toISOString(),
  };
}

export function buildArtifactDto(artifact: ArtifactRow): ArtifactDTO {
  return {
    ...buildArtifactSummaryDto(artifact),
    versions: [...artifact.versions].sort((a, b) => b.version - a.version).map(buildArtifactVersionDto),
    deployments: [...(artifact.deployments || [])]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(buildArtifactDeploymentDto),
  };
}

export async function listArtifactsForMessages(messageIds: string[]): Promise<Record<string, ArtifactSummaryDTO[]>> {
  if (messageIds.length === 0) {
    return {};
  }

  const artifacts = await Promise.all(messageIds.map((messageId) => listArtifactsByMessageId(messageId)));
  const flatArtifacts = artifacts.flat();

  return flatArtifacts.reduce<Record<string, ArtifactSummaryDTO[]>>((acc, artifact) => {
    if (artifact.versions.length === 0) {
      return acc;
    }
    acc[artifact.messageId] = acc[artifact.messageId] || [];
    acc[artifact.messageId].push(buildArtifactSummaryDto(artifact));
    return acc;
  }, {});
}

export async function syncArtifactsForMessage(input: {
  threadId: string;
  messageId: string;
  createdById: string;
  content: string;
}): Promise<ArtifactSummaryDTO[]> {
  const extracted = extractArtifactsFromContent(input.content);
  if (extracted.length === 0) {
    return [];
  }

  const summaries: ArtifactSummaryDTO[] = [];

  for (const item of extracted) {
    let artifact = await findArtifactByMessageKindTitle(input.messageId, item.kind, item.title);

    if (!artifact) {
      const artifactId = randomUUID();
      const now = new Date();
      await prisma.$executeRaw`
        INSERT INTO artifacts (id, threadId, messageId, createdById, kind, title, createdAt, updatedAt)
        VALUES (${artifactId}, ${input.threadId}, ${input.messageId}, ${input.createdById}, ${item.kind}, ${item.title}, ${now}, ${now})
      `;
      await insertArtifactVersion({
        id: randomUUID(),
        artifactId,
        version: 1,
        title: item.title,
        content: item.content,
        contentType: item.contentType,
        metadata: stringifyMetadata(item.metadata),
        sourceMessageId: input.messageId,
        createdById: input.createdById,
        createdAt: now,
      });
      artifact = await getArtifactRow(artifactId);
    } else if (artifact.versions.length === 0) {
      const version = await insertArtifactVersion({
        id: randomUUID(),
        artifactId: artifact.id,
        version: 1,
        title: item.title,
        content: item.content,
        contentType: item.contentType,
        metadata: stringifyMetadata(item.metadata),
        sourceMessageId: input.messageId,
        createdById: input.createdById,
        createdAt: new Date(),
      });
      summaries.push(buildArtifactSummaryDto({ ...artifact, versions: [version] }));
      continue;
    } else {
      await prisma.$executeRaw`
        UPDATE artifacts
        SET title = ${item.title}, updatedAt = ${new Date()}
        WHERE id = ${artifact.id}
      `;
      artifact = await getArtifactRow(artifact.id);
    }

    if (artifact) {
      summaries.push(buildArtifactSummaryDto(artifact));
    }
  }

  return summaries;
}

export async function getArtifactForThread(artifactId: string, threadId: string): Promise<ArtifactDTO | null> {
  const artifact = await getArtifactRow(artifactId);
  if (!artifact || artifact.threadId !== threadId) {
    return null;
  }

  return buildArtifactDto(artifact);
}

export async function createArtifactVersion(input: {
  artifactId: string;
  threadId: string;
  actorId: string;
  title?: string;
  content: string;
  contentType?: string;
  metadata?: Record<string, unknown> | null;
}): Promise<ArtifactDTO | null> {
  const artifact = await getArtifactRow(input.artifactId);
  if (!artifact || artifact.threadId !== input.threadId) {
    return null;
  }

  const latestVersion = artifact.versions.reduce((max, version) => Math.max(max, version.version), 0);
  const title = input.title?.trim() || artifact.title;
  await insertArtifactVersion({
    id: randomUUID(),
    artifactId: artifact.id,
    version: latestVersion + 1,
    title,
    content: input.content,
    contentType: input.contentType || defaultContentType(artifact.kind as ArtifactKind),
    metadata: stringifyMetadata(input.metadata),
    sourceMessageId: null,
    createdById: input.actorId,
    createdAt: new Date(),
  });
  await prisma.$executeRaw`
    UPDATE artifacts
    SET title = ${title}, updatedAt = ${new Date()}
    WHERE id = ${artifact.id}
  `;

  return getArtifactForThread(artifact.id, input.threadId);
}

async function findArtifactByMessageKindTitle(messageId: string, kind: ArtifactKind, title: string): Promise<ArtifactRow | null> {
  const rows = await prisma.$queryRaw<Array<Omit<ArtifactRow, 'versions' | 'deployments'>>>`
    SELECT *
    FROM artifacts
    WHERE messageId = ${messageId}
      AND kind = ${kind}
      AND title = ${title}
    LIMIT 1
  `;
  const artifact = rows[0];
  return artifact ? getArtifactRow(artifact.id) : null;
}

async function listArtifactsByMessageId(messageId: string): Promise<ArtifactRow[]> {
  const rows = await prisma.$queryRaw<Array<Omit<ArtifactRow, 'versions' | 'deployments'>>>`
    SELECT *
    FROM artifacts
    WHERE messageId = ${messageId}
    ORDER BY createdAt ASC
  `;
  const artifacts = await Promise.all(rows.map((row) => getArtifactRow(row.id)));
  return artifacts.filter((artifact): artifact is ArtifactRow => Boolean(artifact));
}

async function getArtifactRow(artifactId: string): Promise<ArtifactRow | null> {
  const rows = await prisma.$queryRaw<Array<Omit<ArtifactRow, 'versions' | 'deployments'>>>`
    SELECT *
    FROM artifacts
    WHERE id = ${artifactId}
    LIMIT 1
  `;
  const artifact = rows[0];
  if (!artifact) {
    return null;
  }

  const [versions, deployments] = await Promise.all([
    prisma.$queryRaw<ArtifactVersionRow[]>`
      SELECT *
      FROM artifact_versions
      WHERE artifactId = ${artifact.id}
      ORDER BY version DESC
    `,
    prisma.$queryRaw<ArtifactDeploymentRow[]>`
      SELECT *
      FROM artifact_deployments
      WHERE artifactId = ${artifact.id}
      ORDER BY createdAt DESC
    `,
  ]);

  return {
    ...artifact,
    versions,
    deployments,
  };
}

async function insertArtifactVersion(input: ArtifactVersionRow): Promise<ArtifactVersionRow> {
  await prisma.$executeRaw`
    INSERT INTO artifact_versions (
      id, artifactId, version, title, content, contentType, metadata, sourceMessageId, createdById, createdAt
    )
    VALUES (
      ${input.id},
      ${input.artifactId},
      ${input.version},
      ${input.title},
      ${input.content},
      ${input.contentType},
      ${input.metadata},
      ${input.sourceMessageId},
      ${input.createdById},
      ${input.createdAt}
    )
  `;
  return input;
}
