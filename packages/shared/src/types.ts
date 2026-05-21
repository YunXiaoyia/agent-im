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
  createdAt: string;
}

export interface SkillDTO {
  id: string;
  name: string;
  description: string | null;
  handler: string;
  createdAt: string;
}

export interface AgentService {
  invoke(context: ChatContext): AsyncIterable<AgentMessage>;
  getStatus(): AgentStatus;
}

export interface ChatContext {
  threadId: string;
  messages: MessageDTO[];
  mentionedBy: string;
  availableAgents: string[];
  depth: number;
  skills?: SkillDTO[];
}

export type AgentMessage =
  | { type: 'text'; content: string }
  | { type: 'tool_use'; toolName: string; parameters: Record<string, unknown> }
  | { type: 'a2a_handoff'; targetAgentId: string; message: string }
  | { type: 'done' };

export interface AgentStatus {
  state: 'idle' | 'busy' | 'error';
  lastError?: string;
}
