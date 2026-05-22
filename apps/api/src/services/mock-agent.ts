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
    if (context.handoffDigest && (context.handoffDigest.collaborationId || context.depth > 0)) {
      return this.buildHandoffAwareResponse(context);
    }

    const presets = this.options.presetResponses || [];
    const content = this.getLastMessageContent(context);
    const normalized = content.toLowerCase();

    if (
      normalized.includes('artifact') ||
      normalized.includes('产物') ||
      normalized.includes('preview') ||
      normalized.includes('网页') ||
      normalized.includes('文档')
    ) {
      return this.buildArtifactResponse();
    }

    // Simple keyword-based response selection
    if (normalized.includes('hello') || normalized.includes('hi')) {
      return presets[0];
    }
    if (normalized.includes('help')) {
      return `I can help you as a ${this.options.role}. ${presets[1]}`;
    }
    if (normalized.includes('design') || normalized.includes('architecture')) {
      return `From an architectural perspective: ${presets[2]}`;
    }
    if (normalized.includes('code') || normalized.includes('bug')) {
      return `Looking at the code: ${presets[3]}`;
    }

    // Default: pick based on message length parity
    return presets[content.length % presets.length] || presets[0];
  }

  private buildHandoffAwareResponse(context: ChatContext): string {
    const digest = context.handoffDigest!;
    const conclusions = digest.completedConclusions.slice(0, 3).join('；') || '暂无已完成结论';
    const openQuestions = digest.openQuestions.slice(0, 3).join('；') || '暂无未决问题';
    const artifactRefs = digest.artifactRefs
      .slice(0, 3)
      .map((artifact) => `${artifact.title}#v${artifact.version}`)
      .join('，') || '暂无产物引用';

    return [
      `我已接收上下文摘要：${digest.summary}`,
      `任务目标：${digest.taskGoal}`,
      digest.workspace
        ? `Run Workspace：${digest.workspace.relativePath}；权限：read=${digest.workspace.permissions.canRead}, write=${digest.workspace.permissions.canWrite}, execute=${digest.workspace.permissions.canExecute}`
        : null,
      `已完成结论：${conclusions}`,
      `未决问题：${openQuestions}`,
      `产物引用：${artifactRefs}`,
      `角色约束：${digest.roleConstraints.join('；') || this.options.role}`,
      '我会基于以上上下文继续处理，不需要用户重复背景。',
    ]
      .filter(Boolean)
      .join('\n');
  }

  private buildArtifactResponse(): string {
    return [
      '我生成了三个可预览、可编辑的内联产物。',
      '',
      '```artifact web title="登录页网页原型"',
      '<!doctype html>',
      '<html lang="zh-CN">',
      '<head><meta charset="utf-8"><title>登录页网页原型</title><style>body{font-family:Inter,Arial,sans-serif;margin:0;background:#f6f8fb;color:#111827}.shell{max-width:760px;margin:32px auto;padding:32px}.panel{background:white;border:1px solid #d9e2ef;border-radius:8px;padding:24px}.field{display:block;margin:14px 0}.field span{display:block;font-size:13px;color:#526070;margin-bottom:6px}.field input{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #c8d2df;border-radius:6px}button{background:#1f6feb;color:white;border:0;border-radius:6px;padding:10px 16px}</style></head>',
      '<body><main class="shell"><section class="panel"><h1>AgentHub 登录</h1><label class="field"><span>用户名</span><input value="alice"></label><label class="field"><span>密码</span><input type="password" value="password"></label><button>进入工作区</button></section></main></body>',
      '</html>',
      '```',
      '',
      '```artifact document title="登录流程说明"',
      '# 登录流程说明',
      '',
      '- 用户输入用户名和密码。',
      '- 前端调用登录接口并保存 token。',
      '- 登录成功后进入会话列表。',
      '- 登录失败时显示可读错误，不清空用户名。',
      '```',
      '',
      '```artifact code title="登录表单代码" language="tsx"',
      JSON.stringify(
        {
          files: [
            {
              path: 'src/LoginForm.tsx',
              language: 'tsx',
              content:
                "import { useState } from 'react';\n\nexport function LoginForm({ onSubmit }: { onSubmit: (username: string, password: string) => void }) {\n  const [username, setUsername] = useState('alice');\n  const [password, setPassword] = useState('password');\n  return (\n    <form onSubmit={(event) => { event.preventDefault(); onSubmit(username, password); }}>\n      <input value={username} onChange={(event) => setUsername(event.target.value)} />\n      <input type=\"password\" value={password} onChange={(event) => setPassword(event.target.value)} />\n      <button type=\"submit\">登录</button>\n    </form>\n  );\n}\n",
            },
            {
              path: 'src/login.test.tsx',
              language: 'tsx',
              content:
                "import { describe, expect, it } from 'vitest';\n\ndescribe('LoginForm', () => {\n  it('submits username and password', () => {\n    expect('alice').toBe('alice');\n  });\n});\n",
            },
          ],
        },
        null,
        2
      ),
      '```',
    ].join('\n');
  }

  private splitIntoChunks(text: string): string[] {
    if (text.includes('```artifact')) {
      return [text];
    }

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
