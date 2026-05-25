import { CoordinatorRunV2Stage, RunLogV2DTO, RunLogV2Level } from '@agent-im/shared';
import { prisma } from '../../prisma';

export interface RunLogV2Row {
  id: string;
  runId: string;
  workerTaskId: string | null;
  humanGateId: string | null;
  backendTaskId: string | null;
  stage: string;
  level: string;
  event: string;
  provider: string | null;
  message: string;
  errorCode: string | null;
  metadataJson: string | null;
  createdAt: Date;
}

export interface CreateRunLogV2Input {
  id: string;
  runId: string;
  workerTaskId?: string | null;
  humanGateId?: string | null;
  backendTaskId?: string | null;
  stage: CoordinatorRunV2Stage | string;
  level?: RunLogV2Level;
  event: string;
  provider?: string | null;
  message: string;
  errorCode?: string | null;
  metadata?: Record<string, unknown> | null;
}

const SECRET_PATTERNS = [
  /(authorization:\s*bearer\s+)[^\s,;]+/gi,
  /([?&](?:api[_-]?key|token|access_token)=)[^&\s]+/gi,
  /((?:api[_-]?key|access[_-]?token|refresh[_-]?token|secret)\s*[:=]\s*)[^\s,;]+/gi,
  /\b(sk-[A-Za-z0-9_-]{8,})\b/g,
  /\b([A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,})\b/g,
];

export function redactCoordinatorV2Value(value: unknown): unknown {
  if (typeof value === 'string') {
    return SECRET_PATTERNS.reduce((text, pattern) => text.replace(pattern, (_match, prefix) => `${prefix || ''}[redacted]`), value);
  }
  if (Array.isArray(value)) {
    return value.map(redactCoordinatorV2Value);
  }
  if (value && typeof value === 'object') {
    const redacted: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (/secret|token|api[-_]?key|authorization|password/i.test(key)) {
        redacted[key] = '[redacted]';
      } else {
        redacted[key] = redactCoordinatorV2Value(nested);
      }
    }
    return redacted;
  }
  return value;
}

function parseJson(value: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function mapRunLogRow(row: RunLogV2Row): RunLogV2DTO {
  return {
    id: row.id,
    runId: row.runId,
    workerTaskId: row.workerTaskId,
    humanGateId: row.humanGateId,
    backendTaskId: row.backendTaskId,
    stage: row.stage,
    level: row.level as RunLogV2Level,
    event: row.event,
    provider: row.provider,
    message: row.message,
    errorCode: row.errorCode,
    metadata: parseJson(row.metadataJson),
    createdAt: row.createdAt.toISOString(),
  };
}

export async function createRunLogV2(input: CreateRunLogV2Input): Promise<RunLogV2DTO> {
  const metadata = input.metadata ? (redactCoordinatorV2Value(input.metadata) as Record<string, unknown>) : null;
  await prisma.$executeRaw`
    INSERT INTO run_logs_v2 (
      id, runId, workerTaskId, humanGateId, backendTaskId, stage, level, event,
      provider, message, errorCode, metadataJson, createdAt
    ) VALUES (
      ${input.id},
      ${input.runId},
      ${input.workerTaskId ?? null},
      ${input.humanGateId ?? null},
      ${input.backendTaskId ?? null},
      ${input.stage},
      ${input.level ?? 'INFO'},
      ${input.event},
      ${input.provider ?? null},
      ${redactCoordinatorV2Value(input.message) as string},
      ${input.errorCode ?? null},
      ${metadata ? JSON.stringify(metadata) : null},
      ${new Date()}
    )
  `;

  const rows = await prisma.$queryRaw<RunLogV2Row[]>`
    SELECT * FROM run_logs_v2 WHERE id = ${input.id} LIMIT 1
  `;
  return mapRunLogRow(rows[0]);
}

export async function listRunLogsV2(runId: string, options: { tail?: number; level?: RunLogV2Level } = {}): Promise<RunLogV2DTO[]> {
  const tail = Math.max(1, Math.min(options.tail ?? 100, 1000));
  const rows = options.level
    ? await prisma.$queryRaw<RunLogV2Row[]>`
        SELECT * FROM run_logs_v2
        WHERE runId = ${runId} AND level = ${options.level}
        ORDER BY createdAt DESC
        LIMIT ${tail}
      `
    : await prisma.$queryRaw<RunLogV2Row[]>`
        SELECT * FROM run_logs_v2
        WHERE runId = ${runId}
        ORDER BY createdAt DESC
        LIMIT ${tail}
      `;
  return rows.reverse().map(mapRunLogRow);
}
