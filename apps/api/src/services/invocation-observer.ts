import type { AgentInvocationDTO } from '@agent-im/shared';

type InvocationFinalizedHandler = (invocation: AgentInvocationDTO) => void | Promise<void>;

const finalizedHandlers = new Set<InvocationFinalizedHandler>();

export function registerInvocationFinalizedHandler(handler: InvocationFinalizedHandler): () => void {
  finalizedHandlers.add(handler);
  return () => finalizedHandlers.delete(handler);
}

export async function notifyInvocationFinalized(invocation: AgentInvocationDTO): Promise<void> {
  for (const handler of finalizedHandlers) {
    try {
      await handler(invocation);
    } catch (error) {
      console.error('[InvocationObserver] handler failed', error);
    }
  }
}
