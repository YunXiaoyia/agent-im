import { AgentService, ChatContext, AgentMessage, AgentStatus, SkillDTO } from '@agent-im/shared';
import { skillRegistry } from './skill-registry';

export interface MockAgentOptions {
  agentId: string;
  agentName: string;
  role: string;
  presetResponses?: string[];
  streamChunks?: boolean;
  chunkDelayMs?: number;
  a2aStrategy?: 'serial' | 'parallel' | 'none';
  skills?: SkillDTO[];
}

export class MockAgentService implements AgentService {
  private options: MockAgentOptions;
  private status: AgentStatus = { state: 'idle' };

  constructor(options: MockAgentOptions) {
    this.options = {
      streamChunks: true,
      chunkDelayMs: 50,
      presetResponses: [
        `Hello! I'm ${options.agentName}, your ${options.role} agent. How can I help you today?`,
        `As a ${options.role}, I can assist with related tasks.`,
        `Understood. Let me analyze that for you.`,
        `Here is my response based on the context provided.`,
      ],
      skills: [],
      ...options,
    };
  }

  async *invoke(context: ChatContext): AsyncIterable<AgentMessage> {
    this.status = { state: 'busy' };

    try {
      if (context.abortSignal?.aborted) {
        return;
      }

      // If the agent has skills and the message asks for a specific skill, yield tool_use
      const toolUse = this.detectToolUse(context);
      if (toolUse && toolUse.type === 'tool_use') {
        yield toolUse;
        if (context.abortSignal?.aborted) {
          return;
        }
        // Execute the skill and yield result as text
        const result = await skillRegistry.execute(toolUse.toolName, {
          agentId: this.options.agentId,
          agentName: this.options.agentName,
          role: this.options.role,
          threadId: context.threadId,
          input: this.getLastMessageContent(context),
          parameters: toolUse.parameters,
        });
        yield { type: 'text', content: `[Skill Result] ${result.output || result.error || 'No output'}` };
      }

      const response = this.pickResponse(context);

      if (this.options.streamChunks) {
        const chunks = this.splitIntoChunks(response);
        for (const chunk of chunks) {
          await this.delay(this.options.chunkDelayMs || 50);
          if (context.abortSignal?.aborted) {
            return;
          }
          yield { type: 'text', content: chunk };
        }
      }

      // PM role can trigger A2A handoff when depth allows and other agents are available
      const a2aMsg = this.pickA2AHandoff(context);
      if (a2aMsg && !context.abortSignal?.aborted) {
        yield a2aMsg;
      }

      if (!context.abortSignal?.aborted) {
        yield { type: 'done' };
      }
    } catch (err: any) {
      this.status = { state: 'error', lastError: err.message };
      yield { type: 'done' };
    } finally {
      this.status = { state: 'idle' };
    }
  }

  getStatus(): AgentStatus {
    return this.status;
  }

  private detectToolUse(context: ChatContext): Extract<AgentMessage, { type: 'tool_use' }> | null {
    const skills = this.options.skills || context.skills || [];
    if (skills.length === 0) return null;

    const content = this.getLastMessageContent(context).toLowerCase();

    // Simple keyword-based skill detection
    for (const skill of skills) {
      const skillName = skill.name.toLowerCase();
      if (content.includes(skillName.replace(/_/g, ' ')) || content.includes(skillName)) {
        return {
          type: 'tool_use',
          toolName: skill.name,
          parameters: { detectedFrom: content },
        };
      }
    }

    return null;
  }

  private getLastMessageContent(context: ChatContext): string {
    const lastMessage = context.messages[context.messages.length - 1];
    return lastMessage?.content || '';
  }

  private pickResponse(context: ChatContext): string {
    const presets = this.options.presetResponses || [];
    const content = this.getLastMessageContent(context);

    // Simple keyword-based response selection
    if (content.toLowerCase().includes('hello') || content.toLowerCase().includes('hi')) {
      return presets[0];
    }
    if (content.toLowerCase().includes('help')) {
      return `I can help you as a ${this.options.role}. ${presets[1]}`;
    }
    if (content.toLowerCase().includes('design') || content.toLowerCase().includes('architecture')) {
      return `From an architectural perspective: ${presets[2]}`;
    }
    if (content.toLowerCase().includes('code') || content.toLowerCase().includes('bug')) {
      return `Looking at the code: ${presets[3]}`;
    }

    // Default: pick based on message length parity
    return presets[content.length % presets.length] || presets[0];
  }

  private splitIntoChunks(text: string): string[] {
    // Split by sentences or phrases for realistic streaming
    const chunks: string[] = [];
    const sentences = text.split(/(?<=[.!?])\s+/);
    for (const sentence of sentences) {
      if (sentence.length <= 20) {
        chunks.push(sentence + ' ');
      } else {
        // Split long sentences into words
        const words = sentence.split(' ');
        let currentChunk = '';
        for (const word of words) {
          currentChunk += word + ' ';
          if (currentChunk.length >= 15) {
            chunks.push(currentChunk);
            currentChunk = '';
          }
        }
        if (currentChunk) {
          chunks.push(currentChunk);
        }
      }
    }
    return chunks.length > 0 ? chunks : [text];
  }

  private pickA2AHandoff(context: ChatContext): AgentMessage | null {
    // Only PM role triggers A2A handoff in mock mode
    if (this.options.role !== 'PM') return null;
    // Respect max cascade depth = 1 (depth 0 -> can handoff, depth >=1 -> cannot)
    if (context.depth >= 1) return null;
    // Need other available agents
    const otherAgents = context.availableAgents.filter((id) => id !== this.options.agentId);
    if (otherAgents.length === 0) return null;

    const strategy = this.options.a2aStrategy || 'serial';
    const targetAgentId = otherAgents[0];

    if (strategy === 'serial') {
      return {
        type: 'a2a_handoff',
        targetAgentId,
        message: `Serial handoff to ${targetAgentId} from PM ${this.options.agentName}`,
      };
    }

    if (strategy === 'parallel') {
      // In parallel mode, handoff to all other agents by yielding multiple a2a_handoff messages
      // However AgentMessage type only supports single target per message.
      // We return the first one here; dispatcher can treat it as parallel signal.
      return {
        type: 'a2a_handoff',
        targetAgentId,
        message: `Parallel handoff to ${targetAgentId} from PM ${this.options.agentName}`,
      };
    }

    return null;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
