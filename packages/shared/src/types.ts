export enum UserType {
  HUMAN = 'HUMAN',
  AGENT = 'AGENT',
  SYSTEM = 'SYSTEM',
}

export enum UserStatus {
  ONLINE = 'ONLINE',
  OFFLINE = 'OFFLINE',
  BUSY = 'BUSY',
}

export enum ThreadType {
  DIRECT = 'DIRECT',
  GROUP = 'GROUP',
  WORKROOM = 'WORKROOM',
}

export enum AgentRole {
  PM = 'PM',
  ARCHITECT = 'ARCHITECT',
  DEV = 'DEV',
  QA = 'QA',
  DESIGNER = 'DESIGNER',
}

export enum MessageType {
  TEXT = 'TEXT',
  SYSTEM = 'SYSTEM',
  TOOL_USE = 'TOOL_USE',
  TOOL_RESULT = 'TOOL_RESULT',
}

export enum ArtifactKind {
  WEB = 'WEB',
  DOCUMENT = 'DOCUMENT',
  CODE = 'CODE',
}

export enum ArtifactDeploymentStatus {
  PENDING = 'PENDING',
  RUNNING = 'RUNNING',
  SUCCEEDED = 'SUCCEEDED',
  FAILED = 'FAILED',
  ROLLED_BACK = 'ROLLED_BACK',
}

export enum AgentInvocationState {
  PENDING = 'PENDING',
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  TIMED_OUT = 'TIMED_OUT',
  CANCELED = 'CANCELED',
}

export enum AgentInvocationOrigin {
  REST = 'REST',
  WS = 'WS',
  A2A = 'A2A',
  COLLABORATION = 'COLLABORATION',
}

export enum CollaborationRunState {
  PENDING = 'PENDING',
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  PARTIAL = 'PARTIAL',
  CONFLICTED = 'CONFLICTED',
  TIMED_OUT = 'TIMED_OUT',
  FAILED = 'FAILED',
  CANCELED = 'CANCELED',
}

export enum CollaborationTriggerType {
  MANUAL = 'manual',
  HIGH_IMPACT = 'high_impact',
  CROSS_DOMAIN = 'cross_domain',
  UNCERTAIN = 'uncertain',
  INFO_GAP = 'info_gap',
}

export enum CollaborationParticipantState {
  PENDING = 'PENDING',
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  SKIPPED = 'SKIPPED',
  FAILED = 'FAILED',
  TIMED_OUT = 'TIMED_OUT',
  CANCELED = 'CANCELED',
}

export enum CollaborationTaskPriority {
  HIGH = 'HIGH',
  NORMAL = 'NORMAL',
  LOW = 'LOW',
}

export enum CollaborationConflictType {
  ARTIFACT = 'ARTIFACT',
  DECISION = 'DECISION',
}

export enum CollaborationConflictState {
  OPEN = 'OPEN',
  RESOLVED = 'RESOLVED',
}

export enum RunWorkspaceState {
  ACTIVE = 'ACTIVE',
  ARCHIVED = 'ARCHIVED',
}

export enum WorkspaceFileOperation {
  PM_DOCUMENT = 'PM_DOCUMENT',
  TASK_DOCUMENT = 'TASK_DOCUMENT',
  INVOCATION_OUTPUT = 'INVOCATION_OUTPUT',
  ARTIFACT_EXPORT = 'ARTIFACT_EXPORT',
  CREATE = 'CREATE',
  UPDATE = 'UPDATE',
  READ = 'READ',
  DELETE = 'DELETE',
}

export enum PmLoopTerminationStatus {
  RUNNING = 'RUNNING',
  NORMAL = 'NORMAL',
  FAILED = 'FAILED',
  NEEDS_CONFIRMATION = 'NEEDS_CONFIRMATION',
}

export enum WorkspaceExecutionStatus {
  PENDING = 'PENDING',
  RUNNING = 'RUNNING',
  SUCCEEDED = 'SUCCEEDED',
  FAILED = 'FAILED',
  TIMED_OUT = 'TIMED_OUT',
  BLOCKED = 'BLOCKED',
}

export interface UserDTO {
  id: string;
  username: string;
  nickname: string | null;
  type: UserType;
  status: UserStatus;
  createdAt: string;
}

export interface AgentConfigDTO {
  id: string;
  userId: string;
  role: AgentRole;
  provider: string;
  model: string;
  systemPrompt: string | null;
  parameters: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface ThreadDTO {
  id: string;
  type: ThreadType;
  name: string | null;
  parentThreadId?: string | null;
  collaborationId?: string | null;
  createdAt: string;
  updatedAt: string;
  members: ThreadMemberDTO[];
}

export interface ThreadMemberDTO {
  id: string;
  threadId: string;
  userId: string;
  user: UserDTO;
  joinedAt: string;
}

export interface MessageDTO {
  id: string;
  threadId: string;
  senderId: string;
  sender: UserDTO;
  type: MessageType;
  content: string;
  mentions: string[];
  artifacts: ArtifactSummaryDTO[];
  createdAt: string;
}

export interface ArtifactSummaryDTO {
  id: string;
  threadId: string;
  messageId: string;
  kind: ArtifactKind;
  title: string;
  latestVersion: ArtifactVersionDTO;
  versionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ArtifactDTO extends ArtifactSummaryDTO {
  versions: ArtifactVersionDTO[];
  deployments: ArtifactDeploymentDTO[];
}

export interface ArtifactVersionDTO {
  id: string;
  artifactId: string;
  version: number;
  title: string;
  content: string;
  contentType: string;
  metadata: Record<string, unknown> | null;
  sourceMessageId: string | null;
  createdById: string;
  createdAt: string;
}

export interface ArtifactDeploymentDTO {
  id: string;
  artifactId: string;
  versionId: string;
  threadId: string;
  actorId: string;
  status: ArtifactDeploymentStatus;
  previewUrl: string | null;
  publishedUrl: string | null;
  errorMessage: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface SkillDTO {
  id: string;
  name: string;
  description: string | null;
  handler: string;
  createdAt: string;
}

export interface InvocationSignalLike {
  aborted: boolean;
  reason?: unknown;
}

export interface AgentService {
  invoke(context: ChatContext): AsyncIterable<AgentMessage>;
  getStatus(): AgentStatus;
}

export interface AgentRuntimeMetadata {
  provider: string;
  model: string;
  adapterId: string;
  runtime: 'mock' | 'external' | 'cli' | 'remote';
  fallbackUsed: boolean;
  fallbackReason?: string;
  unavailableReason?: string;
  capabilities: AgentRuntimeCapabilities;
}

export interface AgentRuntimeCapabilities {
  invocation: boolean;
  stream: boolean;
  session: boolean;
  tools: boolean;
  cancel: boolean;
  fallback: boolean;
  safety: boolean;
  collaboration: boolean;
  models: string[];
  protocol?: string;
}

export interface AgentRuntimeHealth {
  provider: string;
  model: string;
  adapterId: string;
  available: boolean;
  status: AgentStatus;
  fallbackUsed: boolean;
  fallbackReason?: string;
  unavailableReason?: string;
  capabilities: AgentRuntimeCapabilities;
}

export interface ExternalAgentProviderContract {
  invocation: {
    entrypoint: 'AgentService.invoke';
    requiresAgentInvocation: boolean;
    cancellation: 'AbortSignal';
  };
  stream: {
    events: Array<'text' | 'tool_use' | 'tool_result' | 'error' | 'done'>;
    redactsSensitiveFields: boolean;
  };
  session: {
    requiredTraceFields: Array<'threadId' | 'invocationId' | 'sourceMessageId' | 'providerSessionId'>;
  };
  capability: {
    requiredFields: Array<'models' | 'tools' | 'stream' | 'cancel' | 'fallback' | 'safety' | 'collaboration'>;
  };
  safety: {
    requiresAllowlist: boolean;
    forbidsSecretLogging: boolean;
  };
  collaboration: {
    orchestrationOwner: 'CollaborationRun';
    forbidProviderFanout: boolean;
  };
  cliAndRemoteRegistration: {
    registry: 'AgentRuntimeRegistry';
    forbidDirectRouteCalls: boolean;
  };
}

export interface HandoffArtifactReference {
  artifactId: string;
  messageId: string;
  kind: ArtifactKind | string;
  title: string;
  version: number;
  versionId: string;
  sourceMessageId: string | null;
}

export interface AgentResultDigest {
  invocationId: string;
  agentUserId: string;
  participantId?: string | null;
  collaborationId?: string | null;
  sourceMessageId: string;
  providerSessionId: string | null;
  parentInvocationId: string | null;
  rootInvocationId: string;
  summary: string;
  completedConclusions: string[];
  openQuestions: string[];
  artifactRefs: HandoffArtifactReference[];
  generatedAt: string;
}

export interface AgentHandoffDigest {
  summary: string;
  taskGoal: string;
  completedConclusions: string[];
  openQuestions: string[];
  artifactRefs: HandoffArtifactReference[];
  roleConstraints: string[];
  sourceMessageId: string;
  invocationId?: string;
  providerSessionId?: string | null;
  parentInvocationId?: string | null;
  rootInvocationId?: string | null;
  collaborationId?: string | null;
  participantId?: string | null;
  taskTitle?: string | null;
  taskPrompt?: string | null;
  targetAgentId?: string | null;
  callbackToId?: string | null;
  triggerUserId?: string | null;
  context?: string | null;
  workspace?: AgentWorkspaceContext | null;
  generatedAt: string;
}

export interface AgentWorkspaceContext {
  workspaceId: string;
  collaborationId: string;
  threadId: string;
  runId: string;
  relativePath: string;
  agentUserId: string;
  permissions: {
    canRead: boolean;
    canWrite: boolean;
    canExecute: boolean;
    commandAllowlist: string[];
  };
}

export interface ChatContext {
  threadId: string;
  messages: MessageDTO[];
  mentionedBy: string;
  availableAgents: string[];
  invocationId?: string;
  sourceMessageId?: string;
  providerSessionId?: string;
  depth: number;
  skills?: SkillDTO[];
  handoffDigest?: AgentHandoffDigest | null;
  workspace?: AgentWorkspaceContext | null;
  abortSignal?: InvocationSignalLike;
}

export type AgentMessage =
  | { type: 'text'; content: string }
  | { type: 'tool_use'; toolName: string; parameters: Record<string, unknown> }
  | { type: 'tool_result'; toolName: string; result: Record<string, unknown> | string }
  | { type: 'error'; message: string; retryable?: boolean }
  | { type: 'a2a_handoff'; targetAgentId: string; message: string }
  | { type: 'done' };

export interface AgentStatus {
  state: 'idle' | 'busy' | 'error';
  lastError?: string;
}

export interface AgentInvocationDTO {
  id: string;
  threadId: string;
  agentUserId: string;
  sourceMessageId: string;
  providerSessionId: string | null;
  collaborationId: string | null;
  parentInvocationId: string | null;
  rootInvocationId: string;
  depth: number;
  origin: AgentInvocationOrigin;
  state: AgentInvocationState;
  placeholderMessageId: string | null;
  errorMessageId: string | null;
  triggerUserId: string | null;
  canceledById: string | null;
  errorMessage: string | null;
  handoffDigest: AgentHandoffDigest | null;
  resultDigest: AgentResultDigest | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface CollaborationParticipantDTO {
  id: string;
  collaborationId: string;
  targetUserId: string;
  role: AgentRole | string | null;
  taskTitle: string | null;
  taskPrompt: string | null;
  priority: CollaborationTaskPriority | string;
  dependsOn: string[];
  state: CollaborationParticipantState;
  errorMessage: string | null;
  handoffDigest: AgentHandoffDigest | null;
  resultDigest: AgentResultDigest | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  targetUser: UserDTO;
  invocation: AgentInvocationDTO | null;
}

export interface CollaborationTaskMetadata {
  targetAgentId: string;
  role?: AgentRole | string | null;
  taskTitle?: string;
  taskPrompt?: string;
  priority?: CollaborationTaskPriority;
  dependsOn?: string[];
}

export interface CollaborationConflictDTO {
  id: string;
  collaborationId: string;
  type: CollaborationConflictType;
  subjectKey: string;
  state: CollaborationConflictState;
  participantIds: string[];
  details: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface CollaborationRunDTO {
  id: string;
  threadId: string;
  workroomThreadId: string | null;
  workroomThread: ThreadDTO | null;
  workspace: RunWorkspaceDTO | null;
  initiatorId: string;
  callbackToId: string;
  question: string;
  context: string | null;
  plan: string | null;
  runBrief: PmRunBrief | null;
  loopState: PmControlledLoopState | null;
  finalReport: PmFinalReport | null;
  handoffDigest: AgentHandoffDigest | null;
  dispatchStrategy: 'parallel';
  triggerType: CollaborationTriggerType;
  searchEvidenceRefs: string[];
  overrideReason: string | null;
  idempotencyKey: string;
  timeoutMs: number | null;
  state: CollaborationRunState;
  errorMessage: string | null;
  canceledById: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  canceledAt: string | null;
  participants: CollaborationParticipantDTO[];
  conflicts: CollaborationConflictDTO[];
}

export interface PmRunBriefTask {
  targetAgentId: string;
  role: AgentRole | string | null;
  title: string;
  prompt: string;
  priority: CollaborationTaskPriority | string;
  dependsOn: string[];
  required: boolean;
}

export interface PmRunBriefTerminationCriteria {
  normal: string[];
  failure: string[];
  maxIterations: number;
  maxDurationMs: number;
  noProgressLimit: number;
  humanGates: string[];
}

export interface PmRunBrief {
  runId: string;
  threadId: string;
  workroomThreadId: string;
  requirementSummary: string;
  goals: string[];
  tasks: PmRunBriefTask[];
  roleAssignments: Array<{
    agentUserId: string;
    role: AgentRole | string | null;
    responsibility: string;
  }>;
  acceptanceCriteria: string[];
  risks: string[];
  termination: PmRunBriefTerminationCriteria;
  generatedAt: string;
}

export interface PmLoopIterationSnapshot {
  iteration: number;
  at: string;
  action: 'START' | 'CHECK_STATUS' | 'DISPATCH_READY' | 'MERGE_RESULTS' | 'HANDLE_FAILURE' | 'HANDLE_CONFLICT' | 'WRITE_PROGRESS' | 'TERMINATE';
  summary: string;
  participantStates: Record<string, CollaborationParticipantState | string>;
  completedCount: number;
  failedCount: number;
  pendingCount: number;
  runningCount: number;
  skippedCount: number;
  conflictCount: number;
  progressMade: boolean;
}

export interface PmControlledLoopState {
  runId: string;
  status: PmLoopTerminationStatus;
  iteration: number;
  maxIterations: number;
  startedAt: string;
  updatedAt: string;
  deadlineAt: string;
  noProgressCount: number;
  noProgressLimit: number;
  humanGateRequired: boolean;
  humanGateReason: string | null;
  lastProgressKey: string | null;
  terminationReason: string | null;
  normalTerminationCriteria: string[];
  failureTerminationCriteria: string[];
  history: PmLoopIterationSnapshot[];
}

export interface PmFinalReport {
  runId: string;
  generatedAt: string;
  status: PmLoopTerminationStatus;
  terminationReason: string;
  finalArtifactLinks: HandoffArtifactReference[];
  workspaceLinks: Array<{
    path: string;
    contentType: string | null;
  }>;
  deploymentStatus: string;
  testResults: string[];
  unresolvedRisks: string[];
  failedItems: string[];
  followUps: string[];
}

export interface WorkspacePermissionDTO {
  id: string;
  workspaceId: string;
  agentUserId: string;
  participantId: string | null;
  canRead: boolean;
  canWrite: boolean;
  canExecute: boolean;
  commandAllowlist: string[];
  grantedById: string | null;
  createdAt: string;
}

export interface WorkspaceFileEventDTO {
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
  operation: WorkspaceFileOperation | string;
  contentType: string | null;
  size: number | null;
  checksum: string | null;
  success: boolean;
  errorMessage: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface WorkspaceFileEntryDTO {
  path: string;
  operation: WorkspaceFileOperation | string;
  contentType: string | null;
  size: number | null;
  checksum: string | null;
  messageId: string | null;
  artifactId: string | null;
  artifactVersionId: string | null;
  invocationId: string | null;
  participantId: string | null;
  updatedAt: string;
}

export interface WorkspaceExecutionDTO {
  id: string;
  workspaceId: string;
  agentUserId: string;
  invocationId: string | null;
  participantId: string | null;
  command: string;
  args: string[];
  cwd: string;
  status: WorkspaceExecutionStatus | string;
  exitCode: number | null;
  stdout: string | null;
  stderr: string | null;
  durationMs: number | null;
  timeoutMs: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface RunWorkspaceDTO {
  id: string;
  collaborationId: string;
  threadId: string;
  workroomThreadId: string | null;
  relativePath: string;
  state: RunWorkspaceState | string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  permissions: WorkspacePermissionDTO[];
  files: WorkspaceFileEntryDTO[];
  fileEvents: WorkspaceFileEventDTO[];
  executions: WorkspaceExecutionDTO[];
}
