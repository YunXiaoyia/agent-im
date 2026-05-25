import { AgentMessage, ChatContext } from '@agent-im/shared';
import { createAgentRuntime } from '../agent-runtime';
import { redactCoordinatorV2Value } from './coordinator-v2-logs';
import { prepareProviderInvoke } from './provider-policy';

export interface InvokeWorkerV2Input {
  workerTaskId: string;
  provider: string;
  allowFallback: boolean;
  model?: string;
  role: string;
  brief: string;
  context: ChatContext;
}

export interface InvokeWorkerV2Result {
  workerTaskId: string;
  provider: string;
  actualProvider: string;
  fallbackUsed: boolean;
  fallbackReason?: string;
  text: string;
}

export async function invokeWorkerV2(input: InvokeWorkerV2Input): Promise<InvokeWorkerV2Result> {
  const prepared = prepareProviderInvoke(input.provider, input.allowFallback, input.model);
  try {
    const runtime = createAgentRuntime({
      agentId: input.workerTaskId,
      agentName: input.workerTaskId,
      role: input.role,
      provider: prepared.provider,
      model: prepared.model,
      systemPrompt: input.brief,
      parameters: prepared.parameters,
    });

    const chunks: string[] = [];
    for await (const message of runtime.service.invoke(input.context)) {
      collectText(message, chunks);
    }

    return {
      workerTaskId: input.workerTaskId,
      provider: input.provider,
      actualProvider: runtime.metadata.fallbackUsed ? 'mock' : runtime.metadata.provider,
      fallbackUsed: runtime.metadata.fallbackUsed,
      fallbackReason: runtime.metadata.fallbackReason,
      text: chunks.join(''),
    };
  } catch (error) {
    const message = redactCoordinatorV2Value(error instanceof Error ? error.message : String(error));
    throw new Error(`Worker provider invocation failed: ${message}`);
  }
}

function collectText(message: AgentMessage, chunks: string[]): void {
  if (message.type === 'text') {
    chunks.push(message.content);
  } else if (message.type === 'error') {
    throw new Error(message.message);
  }
}
