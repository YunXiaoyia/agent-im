export type CoordinatorV2HarnessProvider = 'mock' | 'qwen' | 'deepseek';
export type CoordinatorV2HarnessBackend = 'mock' | 'hermes';

export interface CoordinatorV2HarnessOptions {
  question?: string;
  providers?: CoordinatorV2HarnessProvider[];
  backend?: CoordinatorV2HarnessBackend;
  fallbackAllowed?: boolean;
  timeoutMs?: number;
}

export interface CoordinatorV2HarnessRunInput {
  question: string;
  providers: CoordinatorV2HarnessProvider[];
  backend: CoordinatorV2HarnessBackend;
  fallbackAllowed: boolean;
  timeoutMs: number;
}

export const defaultCoordinatorV2HarnessOptions: CoordinatorV2HarnessRunInput = {
  question: 'Build a terminal-first SDD coordinator V2',
  providers: ['mock'],
  backend: 'mock',
  fallbackAllowed: false,
  timeoutMs: 30_000,
};

export function createCoordinatorV2HarnessInput(
  options: CoordinatorV2HarnessOptions = {}
): CoordinatorV2HarnessRunInput {
  return {
    question: options.question ?? defaultCoordinatorV2HarnessOptions.question,
    providers: options.providers ?? defaultCoordinatorV2HarnessOptions.providers,
    backend: options.backend ?? defaultCoordinatorV2HarnessOptions.backend,
    fallbackAllowed: options.fallbackAllowed ?? defaultCoordinatorV2HarnessOptions.fallbackAllowed,
    timeoutMs: options.timeoutMs ?? defaultCoordinatorV2HarnessOptions.timeoutMs,
  };
}

export function createCoordinatorV2AuthHeaders(token: string) {
  return {
    authorization: `Bearer ${token}`,
  };
}

export async function waitForCoordinatorV2Condition(
  predicate: () => Promise<boolean> | boolean,
  timeoutMs = 5_000,
  intervalMs = 25
): Promise<void> {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    if (await predicate()) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new Error(`Coordinator V2 condition was not met within ${timeoutMs}ms`);
}
