import { stdin as input, stdout as output } from 'node:process';
import { createInterface } from 'node:readline/promises';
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

const DEFAULT_CLI_PROVIDERS = ['deepseek'];

async function main() {
  const [command = 'run', ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);

  switch (command) {
    case 'run': {
      const interactive = !booleanFlag(args, 'no-interactive');
      const question = await resolveInitialQuestion(args, interactive);
      const providers = runProviders(args);
      const progress = startRunProgress(args, providers);
      let result;
      try {
        result = await createCoordinatorRunV2({
          question,
          backend: (stringFlag(args, 'backend') as any) || 'mock',
          providers,
          allowFallback: booleanFlag(args, 'allow-fallback'),
          interactive,
          timeoutMs: numberFlag(args, 'timeout-ms'),
          mockScenario: stringFlag(args, 'mock-scenario') as any,
        });
      } finally {
        progress.stop();
      }
      render(args, result.run, renderStatus);
      if (interactive && !booleanFlag(args, 'json')) {
        await runInteractiveSession(result.run.id);
      }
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

function runProviders(args: ParsedArgs): string[] {
  return splitProviders(stringFlag(args, 'providers')) ?? splitProviders(process.env.COORDINATOR_V2_DEFAULT_PROVIDERS) ?? DEFAULT_CLI_PROVIDERS;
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
  const finalReport = run.documents.find((document) => document.type === 'FINAL_REPORT');
  const webArtifact = finalReport?.content?.match(/Created webpage artifact: ([^\n]+)/)?.[1];
  return [
    `Run: ${run.id}`,
    `Stage: ${run.stage}`,
    `State: ${run.state}`,
    `Documents: ${run.documents.map((document) => `${document.type}:${document.contentPath}`).join(', ') || 'none'}`,
    webArtifact ? `Web Artifact: ${webArtifact}` : null,
    webArtifact ? `Open: xdg-open ${webArtifact}` : null,
    finalReport?.content ? `PM Report:\n${finalReport.content}` : null,
    `Workers: ${run.workerTasks.map((task) => `${task.id}:${task.state}:${task.provider}:${task.backendTaskId || 'no-backend'}`).join(', ') || 'none'}`,
    `Backend Parent: ${run.backendMappings.find((mapping) => mapping.role === 'PARENT')?.backendTaskId || run.backendParentTaskId || 'none'}`,
    `Provider: ${run.primaryProvider}`,
    `Fallback: ${run.fallbackState}`,
    `Final Report: ${run.finalReportDocumentId || 'none'}`,
    `Errors: ${[run.errorCode, run.errorMessage].filter(Boolean).join(' ') || 'none'}`,
  ].filter((line): line is string => line !== null).join('\n');
}

function startRunProgress(args: ParsedArgs, providers: string[]) {
  if (booleanFlag(args, 'json')) return { stop: () => undefined };
  const isInteractiveOutput = output.isTTY;
  const messages = [
    `PM: received request. Provider=${providers.join(',') || 'mock'}, backend=${stringFlag(args, 'backend') || 'mock'}.`,
    'PM: drafting SDD spec/plan/tasks and dispatching workers...',
    providers.includes('mock') ? 'PM: mock workers are running locally...' : 'PM: workers are calling provider API; this can take a little while...',
  ];
  let index = 0;
  output.write(`${messages[index++]}\n`);
  const timer = setInterval(() => {
    output.write(`${messages[Math.min(index, messages.length - 1)]}\n`);
    index += 1;
  }, isInteractiveOutput ? 3000 : 5000);
  return {
    stop: () => clearInterval(timer),
  };
}

async function resolveInitialQuestion(args: ParsedArgs, interactive: boolean): Promise<string> {
  const flagQuestion = stringFlag(args, 'question')?.trim();
  if (flagQuestion) return flagQuestion;

  if (!interactive && input.isTTY) {
    throw new Error('--question is required when --no-interactive is used');
  }

  const rl = createInterface({ input, output, terminal: input.isTTY && !booleanFlag(args, 'json') });
  try {
    if (input.isTTY && !booleanFlag(args, 'json')) {
      const answer = (await rl.question('Question: ')).trim();
      if (!answer) throw new Error('question is required');
      return answer;
    }

    for await (const line of rl) {
      const question = line.trim();
      if (question) return question;
    }
  } finally {
    rl.close();
  }

  throw new Error('question is required');
}

async function runInteractiveSession(runId: string): Promise<void> {
  if (!input.isTTY) return;

  const rl = createInterface({ input, output, terminal: true });
  output.write(`Interactive run ${runId}. Type /exit to leave.\n`);
  try {
    while (true) {
      const text = (await rl.question('> ')).trim();
      if (!text) continue;
      if (text === '/exit' || text === 'exit' || text === 'quit') break;

      const result = await continueCoordinatorRunV2(runId, { text, interactive: true });
      output.write(
        [
          `Message: ${result.message.id}`,
          `Stage: ${result.run.stage}`,
          `State: ${result.run.state}`,
          `Continuation: ${result.nextAction}`,
          '',
        ].join('\n')
      );
    }
  } finally {
    rl.close();
  }
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
