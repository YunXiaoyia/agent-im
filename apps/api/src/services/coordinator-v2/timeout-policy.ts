import { CoordinatorRunV2State, WorkerTaskV2State } from '@agent-im/shared';

export interface TimeoutDeadlineInput {
  startedAt: Date | string | null;
  timeoutMs: number | null | undefined;
  now?: Date;
}

export function calculateTimeoutDeadline(input: TimeoutDeadlineInput): Date | null {
  if (!input.startedAt || !input.timeoutMs || input.timeoutMs <= 0) {
    return null;
  }
  const startedAt = input.startedAt instanceof Date ? input.startedAt : new Date(input.startedAt);
  return new Date(startedAt.getTime() + input.timeoutMs);
}

export function isTimedOut(input: TimeoutDeadlineInput): boolean {
  const deadline = calculateTimeoutDeadline(input);
  if (!deadline) return false;
  return (input.now ?? new Date()).getTime() >= deadline.getTime();
}

export function transitionRunOnTimeout(input: TimeoutDeadlineInput): CoordinatorRunV2State | null {
  return isTimedOut(input) ? CoordinatorRunV2State.TIMED_OUT : null;
}

export function transitionWorkerOnTimeout(input: TimeoutDeadlineInput): WorkerTaskV2State | null {
  return isTimedOut(input) ? WorkerTaskV2State.TIMED_OUT : null;
}
