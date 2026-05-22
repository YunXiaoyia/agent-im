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
  generatedAt: string;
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
  initiatorId: string;
  callbackToId: string;
  question: string;
  context: string | null;
  plan: string | null;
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
