import { AgentService, ChatContext, AgentMessage, AgentStatus } from '@agent-im/shared';

export interface MockAgentOptions {
  agentId: string;
  agentName: string;
  role: string;
  presetResponses?: string[];
  streamChunks?: boolean;
  chunkDelayMs?: number;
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
      ...options,
    };
  }

  async *invoke(context: ChatContext): AsyncIterable<AgentMessage> {
    this.status = { state: 'busy' };

    try {
      const response = this.pickResponse(context);

      if (this.options.streamChunks) {
        const chunks = this.splitIntoChunks(response);
        for (const chunk of chunks) {
          await this.delay(this.options.chunkDelayMs || 50);
          yield { type: 'text', content: chunk };
        }
      }

      yield { type: 'done' };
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

  private pickResponse(context: ChatContext): string {
    const presets = this.options.presetResponses || [];
    const lastMessage = context.messages[context.messages.length - 1];
    const content = lastMessage?.content || '';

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

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
