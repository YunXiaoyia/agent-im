import {
  continueCoordinatorRunV2,
  createCoordinatorRunV2,
  getCoordinatorRunV2Status,
  getCoordinatorRunV2Report,
  listCoordinatorRunV2Logs,
  answerHumanGateV2,
  cancelCoordinatorRunV2,
} from '../services/coordinator-v2/coordinator-v2-service';
import { getCoordinatorV2ProviderHealth, listCoordinatorV2Providers } from '../services/coordinator-v2/provider-policy';

interface ParsedArgs {
  positional: string[];
  flags: Record<string, string | boolean>;
}

async function main() {
  const [command = 'run', ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);

  switch (command) {
    case 'run': {
      const question = stringFlag(args, 'question');
      if (!question) throw new Error('--question is required');
      const result = await createCoordinatorRunV2({
        question,
        backend: (stringFlag(args, 'backend') as any) || 'mock',
        providers: splitProviders(stringFlag(args, 'providers')),
        allowFallback: booleanFlag(args, 'allow-fallback'),
        interactive: !booleanFlag(args, 'no-interactive'),
        timeoutMs: numberFlag(args, 'timeout-ms'),
        mockScenario: stringFlag(args, 'mock-scenario') as any,
      });
      render(args, result.run, renderStatus);
      break;
    }
    case 'continue': {
      const runId = args.positional[0];
      const text = stringFlag(args, 'text');
      if (!runId) throw new Error('runId is required');
      if (!text) throw new Error('--text is required');
      const result = await continueCoordinatorRunV2(runId, { text, interactive: booleanFlag(args, 'interactive') });
      render(args, result, (value) => {
        const payload = value as Awaited<ReturnType<typeof continueCoordinatorRunV2>>;
        return [
          `Run: ${payload.run.id}`,
          `Message: ${payload.message.id}`,
          `Stage: ${payload.run.stage}`,
          `State: ${payload.run.state}`,
          `Continuation: ${payload.nextAction}`,
          `Queued: ${payload.continuationQueued}`,
        ].join('\n');
      });
      break;
    }
    case 'status': {
      const runId = args.positional[0];
      if (!runId) throw new Error('runId is required');
      render(args, await getCoordinatorRunV2Status(runId), renderStatus);
      break;
    }
    case 'logs': {
      const runId = args.positional[0];
      if (!runId) throw new Error('runId is required');
      const logs = await listCoordinatorRunV2Logs(runId, { tail: numberFlag(args, 'tail') });
      render(args, { runId, logs }, (value) => {
        const payload = value as { runId: string; logs: Awaited<ReturnType<typeof listCoordinatorRunV2Logs>> };
        return [`Run: ${payload.runId}`, ...payload.logs.map((log) => `${log.createdAt} ${log.level} ${log.event} ${log.message}`)].join('\n');
      });
      break;
    }
    case 'report': {
      const runId = args.positional[0];
      if (!runId) throw new Error('runId is required');
      const report = await getCoordinatorRunV2Report(runId);
      render(args, report, (value) => {
        const payload = value as Awaited<ReturnType<typeof getCoordinatorRunV2Report>>;
        return [
          `Run: ${payload.runId}`,
          `State: ${payload.state}`,
          `Final Report: ${payload.finalReport?.contentPath || 'none'}`,
          `Artifacts: ${payload.artifacts.map((artifact) => artifact.path).join(', ') || 'none'}`,
          `Workers: ${payload.workerSummaries.map((worker) => `${worker.taskId}:${worker.state}`).join(', ') || 'none'}`,
          `Risks: ${payload.residualRisks.join(', ') || 'none'}`,
        ].join('\n');
      });
      break;
    }
    case 'answer': {
      const runId = args.positional[0];
      const gateId = args.positional[1];
      const text = stringFlag(args, 'text');
      if (!runId) throw new Error('runId is required');
      if (!gateId) throw new Error('gateId is required');
      if (!text) throw new Error('--text is required');
      const result = await answerHumanGateV2(runId, gateId, { text });
      render(args, result, (value) => {
        const payload = value as Awaited<ReturnType<typeof answerHumanGateV2>>;
        return [
          `Run: ${payload.run.id}`,
          `Gate: ${payload.gate.id}`,
          `Gate Status: ${payload.gate.status}`,
          `State: ${payload.run.state}`,
          `Continuation Queued: ${payload.continuationQueued}`,
        ].join('\n');
      });
      break;
    }
    case 'cancel': {
      const runId = args.positional[0];
      if (!runId) throw new Error('runId is required');
      const run = await cancelCoordinatorRunV2(runId, { reason: stringFlag(args, 'reason') });
      render(args, run, (value) => {
        const payload = value as Awaited<ReturnType<typeof cancelCoordinatorRunV2>>;
        return [
          `Run: ${payload.id}`,
          `State: ${payload.state}`,
          `Canceled Tasks: ${payload.workerTasks.filter((task) => task.state === 'CANCELED').map((task) => task.id).join(', ') || 'none'}`,
          `Partial Report: ${payload.finalReportDocumentId || 'none'}`,
        ].join('\n');
      });
      break;
    }
    case 'providers': {
      const payload = { providers: listCoordinatorV2Providers() };
      render(args, payload, (value) => {
        const list = (value as typeof payload).providers;
        return list.map((provider) => `${provider.provider}\t${provider.runtime}\t${provider.defaultModels.join(',') || 'no-models'}`).join('\n');
      });
      break;
    }
    case 'provider-health': {
      const provider = args.positional[0];
      if (!provider) throw new Error('provider is required');
      const health = getCoordinatorV2ProviderHealth(provider, stringFlag(args, 'model'));
      render(args, health, (value) => {
        const payload = value as ReturnType<typeof getCoordinatorV2ProviderHealth>;
        return [
          `Provider: ${payload.provider}`,
          `Model: ${payload.model}`,
          `Available: ${payload.available}`,
          `Adapter: ${payload.adapterId}`,
          `Unavailable: ${payload.unavailableReason || 'none'}`,
        ].join('\n');
      });
      break;
    }
    default:
      throw new Error(`Coordinator V2 CLI command "${command}" is not implemented yet`);
  }
}

function parseArgs(values: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags: ParsedArgs['flags'] = {};
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!value.startsWith('--')) {
      positional.push(value);
      continue;
    }
    const key = value.slice(2);
    const next = values[index + 1];
    if (!next || next.startsWith('--')) {
      flags[key] = true;
    } else {
      flags[key] = next;
      index += 1;
    }
  }
  return { positional, flags };
}

function stringFlag(args: ParsedArgs, key: string): string | undefined {
  const value = args.flags[key];
  return typeof value === 'string' ? value : undefined;
}

function booleanFlag(args: ParsedArgs, key: string): boolean {
  return args.flags[key] === true || args.flags[key] === 'true';
}

function numberFlag(args: ParsedArgs, key: string): number | undefined {
  const value = stringFlag(args, key);
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function splitProviders(value?: string): string[] | undefined {
  return value?.split(',').map((provider) => provider.trim()).filter(Boolean);
}

function render(args: ParsedArgs, value: unknown, textRenderer: (value: unknown) => string): void {
  if (booleanFlag(args, 'json')) {
    console.log(JSON.stringify(value, null, 2));
  } else {
    console.log(textRenderer(value));
  }
}

function renderStatus(value: unknown): string {
  const run = value as Awaited<ReturnType<typeof getCoordinatorRunV2Status>>;
  return [
    `Run: ${run.id}`,
    `Stage: ${run.stage}`,
    `State: ${run.state}`,
    `Documents: ${run.documents.map((document) => `${document.type}:${document.contentPath}`).join(', ') || 'none'}`,
    `Workers: ${run.workerTasks.map((task) => `${task.id}:${task.state}:${task.backendTaskId || 'no-backend'}`).join(', ') || 'none'}`,
    `Backend Parent: ${run.backendMappings.find((mapping) => mapping.role === 'PARENT')?.backendTaskId || run.backendParentTaskId || 'none'}`,
    `Provider: ${run.primaryProvider}`,
    `Fallback: ${run.fallbackState}`,
    `Final Report: ${run.finalReportDocumentId || 'none'}`,
    `Errors: ${[run.errorCode, run.errorMessage].filter(Boolean).join(' ') || 'none'}`,
  ].join('\n');
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
