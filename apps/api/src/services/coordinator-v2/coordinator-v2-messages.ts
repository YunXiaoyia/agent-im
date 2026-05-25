import { RunMessageV2DTO, RunMessageV2Role, RunMessageV2Source } from '@agent-im/shared';
import { prisma } from '../../prisma';

export interface RunMessageV2Row {
  id: string;
  runId: string;
  role: string;
  source: string;
  content: string;
  round: number;
  metadataJson: string | null;
  createdAt: Date;
}

export interface AppendRunMessageV2Input {
  id: string;
  runId: string;
  role: RunMessageV2Role;
  source: RunMessageV2Source;
  content: string;
  round: number;
  metadata?: Record<string, unknown> | null;
}

function parseJson(value: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function mapRunMessageRow(row: RunMessageV2Row): RunMessageV2DTO {
  return {
    id: row.id,
    runId: row.runId,
    role: row.role as RunMessageV2Role,
    source: row.source as RunMessageV2Source,
    content: row.content,
    round: row.round,
    metadata: parseJson(row.metadataJson),
    createdAt: row.createdAt.toISOString(),
  };
}

export async function appendRunMessageV2(input: AppendRunMessageV2Input): Promise<RunMessageV2DTO> {
  if (!input.content.trim()) {
    throw new Error('Run message content is required');
  }

  await prisma.$executeRaw`
    INSERT INTO run_messages_v2 (id, runId, role, source, content, round, metadataJson, createdAt)
    VALUES (
      ${input.id},
      ${input.runId},
      ${input.role},
      ${input.source},
      ${input.content},
      ${input.round},
      ${input.metadata ? JSON.stringify(input.metadata) : null},
      ${new Date()}
    )
  `;

  const rows = await prisma.$queryRaw<RunMessageV2Row[]>`
    SELECT * FROM run_messages_v2 WHERE id = ${input.id} LIMIT 1
  `;
  return mapRunMessageRow(rows[0]);
}

export async function listRunMessageV2Rows(runId: string): Promise<RunMessageV2Row[]> {
  return prisma.$queryRaw<RunMessageV2Row[]>`
    SELECT * FROM run_messages_v2 WHERE runId = ${runId} ORDER BY createdAt ASC
  `;
}

export async function listRunMessagesV2(runId: string): Promise<RunMessageV2DTO[]> {
  const rows = await listRunMessageV2Rows(runId);
  return rows.map(mapRunMessageRow);
}
