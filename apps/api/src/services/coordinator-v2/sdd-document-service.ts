import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SddDocumentStatus, SddDocumentType } from '@agent-im/shared';
import { prisma } from '../../prisma';
import { SddDocumentRow, mapSddDocumentRow } from './coordinator-v2-repo';

export interface UpsertSddDocumentInput {
  id: string;
  runId: string;
  type: SddDocumentType;
  title: string;
  content?: string | null;
  summary?: string | null;
  contentPath?: string | null;
  artifactId?: string | null;
  provenance?: Record<string, unknown> | null;
  validation?: Record<string, unknown> | null;
  status?: SddDocumentStatus;
}

export function buildSddDocumentRoot(runId: string): string {
  return `artifacts/coordinator-v2/${runId}`;
}

export function buildSddDocumentContentPath(runId: string, type: SddDocumentType, version = 1): string {
  const root = buildSddDocumentRoot(runId);
  const fileNameByType: Record<SddDocumentType, string> = {
    [SddDocumentType.SPEC]: 'spec.md',
    [SddDocumentType.PLAN]: 'plan.md',
    [SddDocumentType.TASKS]: 'tasks.md',
    [SddDocumentType.FINAL_REPORT]: 'final-report.md',
  };
  const baseName = fileNameByType[type];
  return version === 1 ? `${root}/${baseName}` : `${root}/v${version}-${baseName}`;
}

export async function createSddDocument(input: UpsertSddDocumentInput) {
  if (!input.content && !input.contentPath) {
    throw new Error('SDD document content or contentPath is required');
  }

  const rows = await prisma.$queryRaw<Array<{ version: number }>>`
    SELECT COALESCE(MAX(version), 0) + 1 AS version
    FROM sdd_documents
    WHERE runId = ${input.runId} AND type = ${input.type}
  `;
  const version = rows[0]?.version ?? 1;
  const contentPath = input.contentPath ?? buildSddDocumentContentPath(input.runId, input.type, version);
  const now = new Date();
  if (input.content) {
    await writeWorkspaceFile(contentPath, input.content);
  }

  await prisma.$executeRaw`
    INSERT INTO sdd_documents (
      id, runId, type, status, version, title, summary, content, contentPath,
      artifactId, provenanceJson, validationJson, createdAt, updatedAt
    ) VALUES (
      ${input.id},
      ${input.runId},
      ${input.type},
      ${input.status ?? SddDocumentStatus.GENERATED},
      ${version},
      ${input.title},
      ${input.summary ?? null},
      ${input.content ?? null},
      ${contentPath},
      ${input.artifactId ?? null},
      ${input.provenance ? JSON.stringify(input.provenance) : null},
      ${input.validation ? JSON.stringify(input.validation) : null},
      ${now},
      ${now}
    )
  `;

  const created = await prisma.$queryRaw<SddDocumentRow[]>`
    SELECT * FROM sdd_documents WHERE id = ${input.id} LIMIT 1
  `;
  return mapSddDocumentRow(created[0]);
}

export async function writeWorkspaceFile(relativePath: string, content: string): Promise<void> {
  const workspaceRoot = findWorkspaceRoot(process.cwd());
  const absolutePath = path.resolve(workspaceRoot, relativePath);
  if (!absolutePath.startsWith(workspaceRoot + path.sep)) {
    throw new Error('SDD document path must stay inside the workspace');
  }

  await mkdir(path.dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, content, 'utf8');
}

function findWorkspaceRoot(start: string): string {
  let current = path.resolve(start);
  while (current !== path.dirname(current)) {
    if (path.basename(current) === 'agent-im') return current;
    current = path.dirname(current);
  }
  return path.resolve(start, '../..');
}

export function buildFinalReportArtifactMetadata(runId: string, documentId: string, contentPath: string) {
  return {
    runId,
    documentId,
    contentPath,
    artifactPaths: [contentPath],
    generatedAt: new Date().toISOString(),
  };
}
