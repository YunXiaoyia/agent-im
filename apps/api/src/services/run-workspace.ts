import { createHash, randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import {
  ArtifactKind,
  RunWorkspaceState,
  WorkspaceExecutionStatus,
  WorkspaceFileOperation,
  type AgentWorkspaceContext,
  type RunWorkspaceDTO,
  type WorkspaceExecutionDTO,
  type WorkspaceFileEntryDTO,
  type WorkspaceFileEventDTO,
  type WorkspacePermissionDTO,
} from '@agent-im/shared';
import { prisma } from '../prisma';
import { createAuditLog } from './audit-log';

const DEFAULT_COMMAND_ALLOWLIST = ['node', 'npm', 'pnpm', 'npx', 'tsc', 'vitest', 'echo'];
const DEFAULT_EXECUTION_TIMEOUT_MS = 10_000;
const EXECUTION_OUTPUT_LIMIT = 16_000;
const FILE_READ_LIMIT_BYTES = 512_000;

type WorkspaceRow = {
  id: string;
  collaborationId: string;
  threadId: string;
  workroomThreadId: string | null;
  relativePath: string;
  state: string;
  metadata: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type PermissionRow = {
  id: string;
  workspaceId: string;
  agentUserId: string;
  participantId: string | null;
  canRead: boolean | number;
  canWrite: boolean | number;
  canExecute: boolean | number;
  commandAllowlist: string | null;
  grantedById: string | null;
  createdAt: Date;
};

type FileEventRow = {
  id: string;
  workspaceId: string;
  actorId: string | null;
  agentUserId: string | null;
  invocationId: string | null;
  participantId: string | null;
  messageId: string | null;
  artifactId: string | null;
  artifactVersionId: string | null;
  path: string;
  operation: string;
  contentType: string | null;
  size: number | null;
  checksum: string | null;
  success: boolean | number;
  errorMessage: string | null;
  metadata: string | null;
  createdAt: Date;
};

type ExecutionRow = {
  id: string;
  workspaceId: string;
  agentUserId: string;
  invocationId: string | null;
  participantId: string | null;
  command: string;
  args: string | null;
  cwd: string;
  status: string;
  exitCode: number | null;
  stdout: string | null;
  stderr: string | null;
  durationMs: number | null;
  timeoutMs: number;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
};

export class WorkspaceAccessError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = 'WORKSPACE_ACCESS_DENIED') {
    super(message);
    this.name = 'WorkspaceAccessError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface CreateRunWorkspaceInput {
  collaborationId: string;
  threadId: string;
  workroomThreadId?: string | null;
  createdById: string;
  metadata?: Record<string, unknown> | null;
}

export interface GrantWorkspacePermissionInput {
  workspaceId: string;
  agentUserId: string;
  participantId?: string | null;
  grantedById?: string | null;
  canRead?: boolean;
  canWrite?: boolean;
  canExecute?: boolean;
  commandAllowlist?: string[];
}

export interface WorkspaceFileWriteInput {
  workspaceId: string;
  actorId?: string | null;
  agentUserId?: string | null;
  invocationId?: string | null;
  participantId?: string | null;
  messageId?: string | null;
  artifactId?: string | null;
  artifactVersionId?: string | null;
  path: string;
  content: string;
  contentType?: string | null;
  operation: WorkspaceFileOperation | string;
  metadata?: Record<string, unknown> | null;
  enforcePermission?: boolean;
}

export interface WorkspaceFileReadInput {
  workspaceId: string;
  actorId?: string | null;
  agentUserId?: string | null;
  path: string;
  enforcePermission?: boolean;
}

export interface WorkspaceExecutionInput {
  workspaceId: string;
  agentUserId: string;
  invocationId?: string | null;
  participantId?: string | null;
  command: string;
  args?: string[];
  cwd?: string;
  timeoutMs?: number;
}

export interface WorkspaceExecutionResult {
  execution: WorkspaceExecutionDTO;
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

function parseJsonArray(value: string | null | undefined): string[] {
  if (!value) {
    return [];
  }
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function asBoolean(value: boolean | number): boolean {
  return value === true || value === 1;
}

function truncateOutput(value: string): string {
  return value.length > EXECUTION_OUTPUT_LIMIT ? `${value.slice(0, EXECUTION_OUTPUT_LIMIT)}\n[truncated]` : value;
}

function checksum(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

function sanitizePathSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 80) || 'run';
}

function normalizeCommand(command: string): string {
  return path.basename(command.trim());
}

function validateExecutionArgs(args: string[]): void {
  for (const arg of args) {
    const lower = arg.toLowerCase();
    if (
      arg.includes('..') ||
      arg.startsWith('/') ||
      arg.startsWith('~') ||
      lower.includes('.env') ||
      lower.includes('secret') ||
      lower.includes('credential') ||
      lower.includes('token') ||
      lower.includes('process.env')
    ) {
      throw new WorkspaceAccessError('Execution argument is blocked by workspace safety policy', 403, 'EXECUTION_ARG_BLOCKED');
    }
  }
}

function metadataToJson(metadata?: Record<string, unknown> | null): string | null {
  return metadata && Object.keys(metadata).length > 0 ? JSON.stringify(metadata) : null;
}

export function getWorkspaceStorageRoot(): string {
  return path.resolve(process.env.AGENT_IM_RUNS_DIR || path.join(process.cwd(), '.agent-im-runs'));
}

export function buildWorkspaceRelativePath(threadId: string, runId: string): string {
  return path.posix.join('runs', sanitizePathSegment(threadId), sanitizePathSegment(runId));
}

export function resolveWorkspaceAbsolutePath(relativePath: string): string {
  return path.resolve(getWorkspaceStorageRoot(), relativePath);
}

function normalizeWorkspacePath(inputPath: string): string {
  if (typeof inputPath !== 'string' || inputPath.trim().length === 0) {
    throw new WorkspaceAccessError('Workspace path is required', 400, 'INVALID_WORKSPACE_PATH');
  }

  const normalized = path.posix.normalize(inputPath.replace(/\\/g, '/')).replace(/^\/+/, '');
  if (!normalized || normalized === '.' || normalized.startsWith('../') || normalized === '..') {
    throw new WorkspaceAccessError('Workspace path must stay inside current run', 403, 'PATH_OUTSIDE_WORKSPACE');
  }

  const segments = normalized.split('/').filter(Boolean);
  if (segments.length === 0) {
    throw new WorkspaceAccessError('Workspace path must reference a file', 400, 'INVALID_WORKSPACE_PATH');
  }

  const lowerSegments = segments.map((segment) => segment.toLowerCase());
  if (
    lowerSegments.some(
      (segment) =>
        segment === '.env' ||
        segment.startsWith('.env.') ||
        segment.includes('secret') ||
        segment.includes('secrets') ||
        segment.includes('credential') ||
        segment.includes('token')
    )
  ) {
    throw new WorkspaceAccessError('Sensitive workspace path is blocked', 403, 'SENSITIVE_PATH_BLOCKED');
  }

  if (lowerSegments.includes('..') || lowerSegments.includes('node_modules')) {
    throw new WorkspaceAccessError('Workspace path segment is blocked', 403, 'PATH_SEGMENT_BLOCKED');
  }

  return segments.join('/');
}

function ensureResolvedInside(root: string, relativePath: string): string {
  const absolutePath = path.resolve(root, relativePath);
  const relative = path.relative(root, absolutePath);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new WorkspaceAccessError('Resolved path escapes workspace', 403, 'PATH_OUTSIDE_WORKSPACE');
  }
  return absolutePath;
}

async function findWorkspaceRow(workspaceId: string): Promise<WorkspaceRow | null> {
  const rows = await prisma.$queryRaw<WorkspaceRow[]>`
    SELECT *
    FROM run_workspaces
    WHERE id = ${workspaceId}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function findWorkspaceByCollaborationId(collaborationId: string): Promise<WorkspaceRow | null> {
  const rows = await prisma.$queryRaw<WorkspaceRow[]>`
    SELECT *
    FROM run_workspaces
    WHERE collaborationId = ${collaborationId}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

async function requireWorkspaceRow(workspaceId: string): Promise<WorkspaceRow> {
  const workspace = await findWorkspaceRow(workspaceId);
  if (!workspace) {
    throw new WorkspaceAccessError('Run workspace not found', 404, 'WORKSPACE_NOT_FOUND');
  }
  return workspace;
}

async function listPermissions(workspaceId: string): Promise<PermissionRow[]> {
  return prisma.$queryRaw<PermissionRow[]>`
    SELECT *
    FROM run_workspace_permissions
    WHERE workspaceId = ${workspaceId}
    ORDER BY createdAt ASC
  `;
}

async function findPermission(workspaceId: string, agentUserId: string): Promise<PermissionRow | null> {
  const rows = await prisma.$queryRaw<PermissionRow[]>`
    SELECT *
    FROM run_workspace_permissions
    WHERE workspaceId = ${workspaceId}
      AND agentUserId = ${agentUserId}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

async function requirePermission(
  workspaceId: string,
  agentUserId: string | null | undefined,
  capability: 'read' | 'write' | 'execute'
): Promise<PermissionRow> {
  if (!agentUserId) {
    throw new WorkspaceAccessError('Agent scoped workspace permission is required', 403, 'WORKSPACE_AGENT_REQUIRED');
  }
  const permission = await findPermission(workspaceId, agentUserId);
  const allowed =
    permission &&
    ((capability === 'read' && asBoolean(permission.canRead)) ||
      (capability === 'write' && asBoolean(permission.canWrite)) ||
      (capability === 'execute' && asBoolean(permission.canExecute)));

  if (!allowed) {
    await createAuditLog({
      actorId: agentUserId,
      action: `workspace.${capability}.blocked`,
      targetType: 'RUN_WORKSPACE',
      targetId: workspaceId,
      success: false,
      metadata: { reason: 'permission-denied', capability },
    });
    throw new WorkspaceAccessError(`Workspace ${capability} permission denied`, 403, 'WORKSPACE_PERMISSION_DENIED');
  }

  return permission;
}

function permissionToDto(permission: PermissionRow): WorkspacePermissionDTO {
  return {
    id: permission.id,
    workspaceId: permission.workspaceId,
    agentUserId: permission.agentUserId,
    participantId: permission.participantId,
    canRead: asBoolean(permission.canRead),
    canWrite: asBoolean(permission.canWrite),
    canExecute: asBoolean(permission.canExecute),
    commandAllowlist: parseJsonArray(permission.commandAllowlist),
    grantedById: permission.grantedById,
    createdAt: permission.createdAt.toISOString(),
  };
}

function fileEventToDto(event: FileEventRow): WorkspaceFileEventDTO {
  return {
    id: event.id,
    workspaceId: event.workspaceId,
    actorId: event.actorId,
    agentUserId: event.agentUserId,
    invocationId: event.invocationId,
    participantId: event.participantId,
    messageId: event.messageId,
    artifactId: event.artifactId,
    artifactVersionId: event.artifactVersionId,
    path: event.path,
    operation: event.operation,
    contentType: event.contentType,
    size: event.size,
    checksum: event.checksum,
    success: asBoolean(event.success),
    errorMessage: event.errorMessage,
    metadata: parseJsonObject<Record<string, unknown>>(event.metadata),
    createdAt: event.createdAt.toISOString(),
  };
}

function executionToDto(execution: ExecutionRow): WorkspaceExecutionDTO {
  return {
    id: execution.id,
    workspaceId: execution.workspaceId,
    agentUserId: execution.agentUserId,
    invocationId: execution.invocationId,
    participantId: execution.participantId,
    command: execution.command,
    args: parseJsonArray(execution.args),
    cwd: execution.cwd,
    status: execution.status,
    exitCode: execution.exitCode,
    stdout: execution.stdout,
    stderr: execution.stderr,
    durationMs: execution.durationMs,
    timeoutMs: execution.timeoutMs,
    createdAt: execution.createdAt.toISOString(),
    startedAt: execution.startedAt?.toISOString() ?? null,
    finishedAt: execution.finishedAt?.toISOString() ?? null,
  };
}

async function insertFileEvent(input: {
  workspaceId: string;
  actorId?: string | null;
  agentUserId?: string | null;
  invocationId?: string | null;
  participantId?: string | null;
  messageId?: string | null;
  artifactId?: string | null;
  artifactVersionId?: string | null;
  path: string;
  operation: WorkspaceFileOperation | string;
  contentType?: string | null;
  size?: number | null;
  checksum?: string | null;
  success?: boolean;
  errorMessage?: string | null;
  metadata?: Record<string, unknown> | null;
}): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO run_workspace_file_events (
      id, workspaceId, actorId, agentUserId, invocationId, participantId, messageId, artifactId, artifactVersionId,
      path, operation, contentType, size, checksum, success, errorMessage, metadata, createdAt
    ) VALUES (
      ${randomUUID()},
      ${input.workspaceId},
      ${input.actorId ?? null},
      ${input.agentUserId ?? null},
      ${input.invocationId ?? null},
      ${input.participantId ?? null},
      ${input.messageId ?? null},
      ${input.artifactId ?? null},
      ${input.artifactVersionId ?? null},
      ${input.path},
      ${input.operation},
      ${input.contentType ?? null},
      ${input.size ?? null},
      ${input.checksum ?? null},
      ${input.success ?? true},
      ${input.errorMessage ?? null},
      ${metadataToJson(input.metadata)},
      ${new Date()}
    )
  `;
}

async function listFileEvents(workspaceId: string, limit = 80): Promise<FileEventRow[]> {
  return prisma.$queryRaw<FileEventRow[]>`
    SELECT *
    FROM run_workspace_file_events
    WHERE workspaceId = ${workspaceId}
    ORDER BY createdAt DESC
    LIMIT ${limit}
  `;
}

async function listExecutions(workspaceId: string, limit = 40): Promise<ExecutionRow[]> {
  return prisma.$queryRaw<ExecutionRow[]>`
    SELECT *
    FROM run_workspace_executions
    WHERE workspaceId = ${workspaceId}
    ORDER BY createdAt DESC
    LIMIT ${limit}
  `;
}

function collapseFileEntries(events: FileEventRow[]): WorkspaceFileEntryDTO[] {
  const latestByPath = new Map<string, FileEventRow>();
  for (const event of events) {
    if (!asBoolean(event.success)) {
      continue;
    }
    if (!latestByPath.has(event.path)) {
      latestByPath.set(event.path, event);
    }
  }
  return Array.from(latestByPath.values())
    .map((event) => ({
      path: event.path,
      operation: event.operation,
      contentType: event.contentType,
      size: event.size,
      checksum: event.checksum,
      messageId: event.messageId,
      artifactId: event.artifactId,
      artifactVersionId: event.artifactVersionId,
      invocationId: event.invocationId,
      participantId: event.participantId,
      updatedAt: event.createdAt.toISOString(),
    }))
    .sort((left, right) => left.path.localeCompare(right.path));
}

async function buildWorkspaceDto(workspace: WorkspaceRow): Promise<RunWorkspaceDTO> {
  const [permissions, fileEvents, executions] = await Promise.all([
    listPermissions(workspace.id),
    listFileEvents(workspace.id),
    listExecutions(workspace.id),
  ]);

  return {
    id: workspace.id,
    collaborationId: workspace.collaborationId,
    threadId: workspace.threadId,
    workroomThreadId: workspace.workroomThreadId,
    relativePath: workspace.relativePath,
    state: workspace.state,
    metadata: parseJsonObject<Record<string, unknown>>(workspace.metadata),
    createdAt: workspace.createdAt.toISOString(),
    updatedAt: workspace.updatedAt.toISOString(),
    permissions: permissions.map(permissionToDto),
    fileEvents: fileEvents.map(fileEventToDto),
    files: collapseFileEntries(fileEvents),
    executions: executions.map(executionToDto),
  };
}

export async function getRunWorkspace(workspaceId: string): Promise<RunWorkspaceDTO | null> {
  const workspace = await findWorkspaceRow(workspaceId);
  return workspace ? buildWorkspaceDto(workspace) : null;
}

export async function getRunWorkspaceByCollaborationId(collaborationId: string): Promise<RunWorkspaceDTO | null> {
  const workspace = await findWorkspaceByCollaborationId(collaborationId);
  return workspace ? buildWorkspaceDto(workspace) : null;
}

export async function createRunWorkspace(input: CreateRunWorkspaceInput): Promise<RunWorkspaceDTO> {
  const existing = await findWorkspaceByCollaborationId(input.collaborationId);
  if (existing) {
    return buildWorkspaceDto(existing);
  }

  const workspaceId = randomUUID();
  const relativePath = buildWorkspaceRelativePath(input.threadId, input.collaborationId);
  const now = new Date();
  await fs.mkdir(resolveWorkspaceAbsolutePath(relativePath), { recursive: true });
  await prisma.$executeRaw`
    INSERT INTO run_workspaces (
      id, collaborationId, threadId, workroomThreadId, relativePath, state, metadata, createdAt, updatedAt
    ) VALUES (
      ${workspaceId},
      ${input.collaborationId},
      ${input.threadId},
      ${input.workroomThreadId ?? null},
      ${relativePath},
      ${RunWorkspaceState.ACTIVE},
      ${metadataToJson(input.metadata)},
      ${now},
      ${now}
    )
  `;
  await createAuditLog({
    actorId: input.createdById,
    action: 'workspace.create',
    targetType: 'RUN_WORKSPACE',
    targetId: workspaceId,
    threadId: input.threadId,
    metadata: {
      collaborationId: input.collaborationId,
      relativePath,
      workroomThreadId: input.workroomThreadId ?? null,
    },
  });

  const workspace = await requireWorkspaceRow(workspaceId);
  return buildWorkspaceDto(workspace);
}

export async function grantWorkspacePermission(input: GrantWorkspacePermissionInput): Promise<WorkspacePermissionDTO> {
  await requireWorkspaceRow(input.workspaceId);
  const commandAllowlist = input.commandAllowlist?.length ? input.commandAllowlist.map(normalizeCommand) : DEFAULT_COMMAND_ALLOWLIST;
  const now = new Date();
  const existing = await findPermission(input.workspaceId, input.agentUserId);
  if (existing) {
    await prisma.$executeRaw`
      UPDATE run_workspace_permissions
      SET participantId = COALESCE(${input.participantId ?? null}, participantId),
          canRead = ${input.canRead ?? true},
          canWrite = ${input.canWrite ?? true},
          canExecute = ${input.canExecute ?? false},
          commandAllowlist = ${JSON.stringify(commandAllowlist)},
          grantedById = ${input.grantedById ?? null}
      WHERE id = ${existing.id}
    `;
  } else {
    await prisma.$executeRaw`
      INSERT INTO run_workspace_permissions (
        id, workspaceId, agentUserId, participantId, canRead, canWrite, canExecute, commandAllowlist, grantedById, createdAt
      ) VALUES (
        ${randomUUID()},
        ${input.workspaceId},
        ${input.agentUserId},
        ${input.participantId ?? null},
        ${input.canRead ?? true},
        ${input.canWrite ?? true},
        ${input.canExecute ?? false},
        ${JSON.stringify(commandAllowlist)},
        ${input.grantedById ?? null},
        ${now}
      )
    `;
  }

  await createAuditLog({
    actorId: input.grantedById ?? null,
    action: 'workspace.permission.grant',
    targetType: 'RUN_WORKSPACE',
    targetId: input.workspaceId,
    metadata: {
      agentUserId: input.agentUserId,
      participantId: input.participantId ?? null,
      canRead: input.canRead ?? true,
      canWrite: input.canWrite ?? true,
      canExecute: input.canExecute ?? false,
      commandAllowlist,
    },
  });

  const permission = await findPermission(input.workspaceId, input.agentUserId);
  if (!permission) {
    throw new Error('Workspace permission failed to persist');
  }
  return permissionToDto(permission);
}

export async function writeWorkspaceFile(input: WorkspaceFileWriteInput): Promise<WorkspaceFileEventDTO> {
  const workspace = await requireWorkspaceRow(input.workspaceId);
  let normalizedPath = '';
  try {
    normalizedPath = normalizeWorkspacePath(input.path);
    if (input.enforcePermission !== false) {
      await requirePermission(workspace.id, input.agentUserId ?? input.actorId, 'write');
    }
    const root = resolveWorkspaceAbsolutePath(workspace.relativePath);
    const absolutePath = ensureResolvedInside(root, normalizedPath);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, input.content, 'utf8');
    const size = Buffer.byteLength(input.content, 'utf8');
    const digest = checksum(input.content);
    await insertFileEvent({
      ...input,
      path: normalizedPath,
      size,
      checksum: digest,
      success: true,
    });
    await createAuditLog({
      actorId: input.actorId ?? input.agentUserId ?? null,
      action: 'workspace.file.write',
      targetType: 'RUN_WORKSPACE',
      targetId: workspace.id,
      threadId: workspace.threadId,
      metadata: {
        path: normalizedPath,
        operation: input.operation,
        agentUserId: input.agentUserId ?? null,
        invocationId: input.invocationId ?? null,
        participantId: input.participantId ?? null,
        artifactId: input.artifactId ?? null,
      },
    });

    const events = await listFileEvents(workspace.id, 1);
    return fileEventToDto(events[0]);
  } catch (error: any) {
    await insertFileEvent({
      workspaceId: workspace.id,
      actorId: input.actorId ?? null,
      agentUserId: input.agentUserId ?? null,
      invocationId: input.invocationId ?? null,
      participantId: input.participantId ?? null,
      messageId: input.messageId ?? null,
      artifactId: input.artifactId ?? null,
      artifactVersionId: input.artifactVersionId ?? null,
      path: normalizedPath || input.path,
      operation: input.operation,
      contentType: input.contentType ?? null,
      success: false,
      errorMessage: error?.message || 'Workspace file write failed',
      metadata: input.metadata ?? null,
    });
    await createAuditLog({
      actorId: input.actorId ?? input.agentUserId ?? null,
      action: 'workspace.file.write',
      targetType: 'RUN_WORKSPACE',
      targetId: workspace.id,
      threadId: workspace.threadId,
      success: false,
      metadata: {
        path: normalizedPath || input.path,
        reason: error?.message || 'Workspace file write failed',
      },
    });
    throw error;
  }
}

export async function readWorkspaceFile(input: WorkspaceFileReadInput): Promise<{
  path: string;
  content: string;
  size: number;
  checksum: string;
}> {
  const workspace = await requireWorkspaceRow(input.workspaceId);
  let normalizedPath = '';
  try {
    normalizedPath = normalizeWorkspacePath(input.path);
    if (input.enforcePermission !== false) {
      await requirePermission(workspace.id, input.agentUserId ?? input.actorId, 'read');
    }
    const root = resolveWorkspaceAbsolutePath(workspace.relativePath);
    const absolutePath = ensureResolvedInside(root, normalizedPath);
    const stat = await fs.stat(absolutePath);
    if (!stat.isFile()) {
      throw new WorkspaceAccessError('Workspace path is not a file', 400, 'WORKSPACE_PATH_NOT_FILE');
    }
    if (stat.size > FILE_READ_LIMIT_BYTES) {
      throw new WorkspaceAccessError('Workspace file is too large to read through API', 413, 'WORKSPACE_FILE_TOO_LARGE');
    }
    const content = await fs.readFile(absolutePath, 'utf8');
    await insertFileEvent({
      workspaceId: workspace.id,
      actorId: input.actorId ?? null,
      agentUserId: input.agentUserId ?? null,
      path: normalizedPath,
      operation: WorkspaceFileOperation.READ,
      size: Buffer.byteLength(content, 'utf8'),
      checksum: checksum(content),
      success: true,
    });
    return {
      path: normalizedPath,
      content,
      size: Buffer.byteLength(content, 'utf8'),
      checksum: checksum(content),
    };
  } catch (error: any) {
    await insertFileEvent({
      workspaceId: workspace.id,
      actorId: input.actorId ?? null,
      agentUserId: input.agentUserId ?? null,
      path: normalizedPath || input.path,
      operation: WorkspaceFileOperation.READ,
      success: false,
      errorMessage: error?.message || 'Workspace file read failed',
    });
    await createAuditLog({
      actorId: input.actorId ?? input.agentUserId ?? null,
      action: 'workspace.file.read',
      targetType: 'RUN_WORKSPACE',
      targetId: workspace.id,
      threadId: workspace.threadId,
      success: false,
      metadata: {
        path: normalizedPath || input.path,
        reason: error?.message || 'Workspace file read failed',
      },
    });
    throw error;
  }
}

export async function exportArtifactVersionToWorkspace(input: {
  workspaceId: string;
  actorId?: string | null;
  agentUserId?: string | null;
  invocationId?: string | null;
  participantId?: string | null;
  messageId?: string | null;
  artifact: {
    id: string;
    kind: string;
    title: string;
    versions: Array<{
      id: string;
      version: number;
      title: string;
      content: string;
      contentType: string;
      sourceMessageId: string | null;
    }>;
  };
}): Promise<WorkspaceFileEventDTO | null> {
  const latest = [...input.artifact.versions].sort((left, right) => right.version - left.version)[0];
  if (!latest) {
    return null;
  }
  const extension =
    input.artifact.kind === ArtifactKind.WEB
      ? 'html'
      : input.artifact.kind === ArtifactKind.CODE
        ? 'json'
        : 'md';
  const filename = `${sanitizePathSegment(input.artifact.title)}-v${latest.version}.${extension}`;
  return writeWorkspaceFile({
    workspaceId: input.workspaceId,
    actorId: input.actorId ?? input.agentUserId ?? null,
    agentUserId: input.agentUserId ?? null,
    invocationId: input.invocationId ?? null,
    participantId: input.participantId ?? null,
    messageId: input.messageId ?? latest.sourceMessageId,
    artifactId: input.artifact.id,
    artifactVersionId: latest.id,
    path: path.posix.join('artifacts', filename),
    content: latest.content,
    contentType: latest.contentType,
    operation: WorkspaceFileOperation.ARTIFACT_EXPORT,
    metadata: {
      artifactKind: input.artifact.kind,
      artifactTitle: input.artifact.title,
      version: latest.version,
    },
    enforcePermission: false,
  });
}

async function insertExecution(input: {
  workspaceId: string;
  agentUserId: string;
  invocationId?: string | null;
  participantId?: string | null;
  command: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
  status: WorkspaceExecutionStatus;
  startedAt?: Date | null;
  finishedAt?: Date | null;
  exitCode?: number | null;
  stdout?: string | null;
  stderr?: string | null;
  durationMs?: number | null;
}): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRaw`
    INSERT INTO run_workspace_executions (
      id, workspaceId, agentUserId, invocationId, participantId, command, args, cwd, status,
      exitCode, stdout, stderr, durationMs, timeoutMs, createdAt, startedAt, finishedAt
    ) VALUES (
      ${id},
      ${input.workspaceId},
      ${input.agentUserId},
      ${input.invocationId ?? null},
      ${input.participantId ?? null},
      ${input.command},
      ${JSON.stringify(input.args)},
      ${input.cwd},
      ${input.status},
      ${input.exitCode ?? null},
      ${input.stdout ?? null},
      ${input.stderr ?? null},
      ${input.durationMs ?? null},
      ${input.timeoutMs},
      ${new Date()},
      ${input.startedAt ?? null},
      ${input.finishedAt ?? null}
    )
  `;
  return id;
}

async function updateExecution(input: {
  executionId: string;
  status: WorkspaceExecutionStatus;
  exitCode?: number | null;
  stdout?: string | null;
  stderr?: string | null;
  durationMs?: number | null;
  finishedAt?: Date | null;
}): Promise<void> {
  await prisma.$executeRaw`
    UPDATE run_workspace_executions
    SET status = ${input.status},
        exitCode = ${input.exitCode ?? null},
        stdout = ${input.stdout ?? null},
        stderr = ${input.stderr ?? null},
        durationMs = ${input.durationMs ?? null},
        finishedAt = ${input.finishedAt ?? new Date()}
    WHERE id = ${input.executionId}
  `;
}

async function getExecution(executionId: string): Promise<ExecutionRow> {
  const rows = await prisma.$queryRaw<ExecutionRow[]>`
    SELECT *
    FROM run_workspace_executions
    WHERE id = ${executionId}
    LIMIT 1
  `;
  if (!rows[0]) {
    throw new Error('Workspace execution not found');
  }
  return rows[0];
}

async function runChildProcess(input: {
  command: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
}): Promise<{ status: WorkspaceExecutionStatus; exitCode: number | null; stdout: string; stderr: string; durationMs: number }> {
  const startedAt = Date.now();
  return new Promise((resolve) => {
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let timedOut = false;
    const child = spawn(input.command, input.args, {
      cwd: input.cwd,
      env: {
        PATH: process.env.PATH || '',
        NODE_ENV: process.env.NODE_ENV || 'test',
      },
      shell: false,
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, input.timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdoutChunks.push(Buffer.from(chunk));
    });
    child.stderr.on('data', (chunk) => {
      stderrChunks.push(Buffer.from(chunk));
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      const stdout = truncateOutput(Buffer.concat(stdoutChunks).toString('utf8'));
      const stderr = truncateOutput(`${Buffer.concat(stderrChunks).toString('utf8')}${error.message}`);
      resolve({
        status: WorkspaceExecutionStatus.FAILED,
        exitCode: null,
        stdout,
        stderr,
        durationMs: Date.now() - startedAt,
      });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const stdout = truncateOutput(Buffer.concat(stdoutChunks).toString('utf8'));
      const stderr = truncateOutput(Buffer.concat(stderrChunks).toString('utf8'));
      resolve({
        status: timedOut
          ? WorkspaceExecutionStatus.TIMED_OUT
          : code === 0
            ? WorkspaceExecutionStatus.SUCCEEDED
            : WorkspaceExecutionStatus.FAILED,
        exitCode: code,
        stdout,
        stderr,
        durationMs: Date.now() - startedAt,
      });
    });
  });
}

export async function executeWorkspaceCommand(input: WorkspaceExecutionInput): Promise<WorkspaceExecutionResult> {
  const workspace = await requireWorkspaceRow(input.workspaceId);
  const permission = await requirePermission(workspace.id, input.agentUserId, 'execute');
  const command = normalizeCommand(input.command);
  const args = (input.args || []).map((arg) => String(arg));
  validateExecutionArgs(args);
  const allowlist = parseJsonArray(permission.commandAllowlist);
  const timeoutMs = Math.max(100, Math.min(input.timeoutMs || DEFAULT_EXECUTION_TIMEOUT_MS, 30_000));
  const cwdRelative = !input.cwd || input.cwd.trim() === '' || input.cwd.trim() === '.' ? '.' : normalizeWorkspacePath(input.cwd);
  const root = resolveWorkspaceAbsolutePath(workspace.relativePath);
  const cwd = cwdRelative === '.' ? root : ensureResolvedInside(root, cwdRelative);
  await fs.mkdir(cwd, { recursive: true });

  if (!allowlist.includes(command)) {
    const executionId = await insertExecution({
      workspaceId: workspace.id,
      agentUserId: input.agentUserId,
      invocationId: input.invocationId ?? null,
      participantId: input.participantId ?? null,
      command,
      args,
      cwd: cwdRelative,
      timeoutMs,
      status: WorkspaceExecutionStatus.BLOCKED,
      startedAt: new Date(),
      finishedAt: new Date(),
      stderr: `Command ${command} is not allowed`,
    });
    await createAuditLog({
      actorId: input.agentUserId,
      action: 'workspace.execution.blocked',
      targetType: 'RUN_WORKSPACE_EXECUTION',
      targetId: executionId,
      threadId: workspace.threadId,
      success: false,
      metadata: {
        workspaceId: workspace.id,
        command,
        allowlist,
        reason: 'command-not-allowed',
      },
    });
    throw new WorkspaceAccessError(`Command ${command} is not allowed`, 403, 'COMMAND_NOT_ALLOWED');
  }

  const executionId = await insertExecution({
    workspaceId: workspace.id,
    agentUserId: input.agentUserId,
    invocationId: input.invocationId ?? null,
    participantId: input.participantId ?? null,
    command,
    args,
    cwd: cwdRelative,
    timeoutMs,
    status: WorkspaceExecutionStatus.RUNNING,
    startedAt: new Date(),
  });

  const result = await runChildProcess({
    command,
    args,
    cwd,
    timeoutMs,
  });
  await updateExecution({
    executionId,
    status: result.status,
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
    durationMs: result.durationMs,
  });
  await createAuditLog({
    actorId: input.agentUserId,
    action: 'workspace.execution.run',
    targetType: 'RUN_WORKSPACE_EXECUTION',
    targetId: executionId,
    threadId: workspace.threadId,
    success: result.status === WorkspaceExecutionStatus.SUCCEEDED,
    metadata: {
      workspaceId: workspace.id,
      command,
      args,
      status: result.status,
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      timeoutMs,
    },
  });

  return { execution: executionToDto(await getExecution(executionId)) };
}

export function buildWorkspaceContext(input: {
  workspace: RunWorkspaceDTO;
  agentUserId: string;
}): AgentWorkspaceContext | null {
  const permission = input.workspace.permissions.find((item) => item.agentUserId === input.agentUserId);
  if (!permission) {
    return null;
  }
  return {
    workspaceId: input.workspace.id,
    collaborationId: input.workspace.collaborationId,
    threadId: input.workspace.threadId,
    runId: input.workspace.collaborationId,
    relativePath: input.workspace.relativePath,
    agentUserId: input.agentUserId,
    permissions: {
      canRead: permission.canRead,
      canWrite: permission.canWrite,
      canExecute: permission.canExecute,
      commandAllowlist: permission.commandAllowlist,
    },
  };
}

export async function findWorkspaceContextForInvocation(input: {
  collaborationId?: string | null;
  agentUserId: string;
}): Promise<AgentWorkspaceContext | null> {
  if (!input.collaborationId) {
    return null;
  }
  const workspace = await getRunWorkspaceByCollaborationId(input.collaborationId);
  if (!workspace) {
    return null;
  }
  return buildWorkspaceContext({ workspace, agentUserId: input.agentUserId });
}
