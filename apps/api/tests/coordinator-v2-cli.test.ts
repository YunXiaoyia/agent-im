import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

function runCli(args: string[], input?: string) {
  const output = execFileSync('pnpm', ['--silent', '--filter', 'api', 'v2:run', ...args], {
    cwd: process.cwd().replace(/\/apps\/api$/, ''),
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'test', VITEST: '1' },
    input,
  });
  return output;
}

function apiCli(command: string, args: string[]) {
  return execFileSync('pnpm', ['--silent', '--filter', 'api', `v2:${command}`, ...args], {
    cwd: process.cwd().replace(/\/apps\/api$/, ''),
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'test', VITEST: '1' },
  });
}

function rootCli(script: string, args: string[]) {
  return execFileSync('pnpm', ['--silent', '--filter', 'api', script, ...args], {
    cwd: process.cwd().replace(/\/apps\/api$/, ''),
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'test', VITEST: '1' },
  });
}

describe('Coordinator V2 CLI US1', () => {
  it('prints required JSON fields for run, continue, status, and logs', () => {
    const created = JSON.parse(
      runCli(['--question', 'CLI mock status required fields', '--backend', 'mock', '--providers', 'mock', '--no-interactive', '--json'])
    );
    expect(created.id).toMatch(/^run_v2_/);
    expect(created.stage).toBeDefined();
    expect(created.state).toBeDefined();
    expect(created.documents.every((document: any) => document.contentPath)).toBe(true);
    expect(created.workerTasks.every((task: any) => task.id && task.state && task.backendTaskId)).toBe(true);
    expect(created.primaryProvider).toBe('mock');
    expect(created.fallbackState).toBeDefined();
    expect(created.backendMappings.some((mapping: any) => mapping.role === 'PARENT')).toBe(true);
    expect(created.errorCode).toBeNull();
    expect(created.blockedReason).toBeNull();
    expect(created.conflictSummary).toBeNull();
    expect(created.finalReportDocumentId).toBeTruthy();

    const continued = JSON.parse(apiCli('continue', [created.id, '--text', 'CLI continuation', '--json']));
    expect(continued.run.id).toBe(created.id);
    expect(continued.message.id).toBeDefined();
    expect(continued.nextAction).toBeDefined();

    const status = JSON.parse(apiCli('status', [created.id, '--json']));
    expect(status.messages.map((message: any) => message.source)).toContain('CONTINUE_COMMAND');
    expect(status.workerTasks).toHaveLength(3);

    const logs = JSON.parse(apiCli('logs', [created.id, '--tail', '20', '--json']));
    expect(logs.runId).toBe(created.id);
    expect(logs.logs.every((log: any) => log.createdAt && log.event && log.message)).toBe(true);

    const report = JSON.parse(apiCli('report', [created.id, '--json']));
    expect(report.runId).toBe(created.id);
    expect(report.finalReport.contentPath).toContain('final-report.md');
    expect(report.artifacts.map((artifact: any) => artifact.type)).toContain('FINAL_REPORT');
    expect(report.workerSummaries).toHaveLength(3);
  });

  it('accepts the initial question from stdin when --question is omitted', () => {
    const created = JSON.parse(runCli(['--backend', 'mock', '--providers', 'mock', '--json'], 'CLI stdin question\n'));
    expect(created.id).toMatch(/^run_v2_/);
    expect(created.messages.map((message: any) => message.content)).toContain('CLI stdin question');
  });

  it('defaults terminal worker provider to DeepSeek when --providers is omitted', () => {
    const created = JSON.parse(runCli(['--question', 'CLI default provider', '--backend', 'mock', '--no-interactive', '--json']));
    expect(created.primaryProvider).toBe('deepseek');
    expect(created.workerTasks.every((task: any) => task.provider === 'deepseek')).toBe(true);
  });

  it('answers gates from the terminal and renders blocked/conflicted state', () => {
    const gated = JSON.parse(
      runCli(['--question', 'CLI gate scenario', '--backend', 'mock', '--providers', 'mock', '--mock-scenario', 'gate', '--no-interactive', '--json'])
    );
    expect(gated.state).toBe('BLOCKED');
    expect(gated.humanGates[0].status).toBe('OPEN');

    const answer = JSON.parse(apiCli('answer', [gated.id, gated.humanGates[0].id, '--text', 'Use option A', '--json']));
    expect(answer.gate.status).toBe('ANSWERED');
    expect(answer.run.state).toBe('COMPLETED');
  });

  it('cancels a long-running mock run and prints canceled report fields', () => {
    const run = JSON.parse(
      runCli(['--question', 'CLI cancel scenario', '--backend', 'mock', '--providers', 'mock', '--mock-scenario', 'long-running', '--no-interactive', '--json'])
    );
    expect(run.state).toBe('RUNNING');

    const canceled = JSON.parse(apiCli('cancel', [run.id, '--reason', 'operator stop', '--json']));
    expect(canceled.state).toBe('CANCELED');
    expect(canceled.workerTasks.map((task: any) => task.state)).toContain('CANCELED');

    const report = JSON.parse(apiCli('report', [run.id, '--json']));
    expect(report.workerSummaries.map((worker: any) => worker.state)).toContain('CANCELED');
  });

  it('prints provider list and provider health without secrets', () => {
    const providers = JSON.parse(rootCli('v2:providers', ['--json']));
    expect(providers.providers.map((provider: any) => provider.provider)).toEqual(expect.arrayContaining(['mock', 'qwen', 'deepseek']));

    const health = JSON.parse(rootCli('v2:provider-health', ['qwen', '--model', 'qwen-plus', '--json']));
    expect(health.provider).toBe('qwen');
    expect(JSON.stringify(health)).not.toMatch(/DASHSCOPE_API_KEY|sk-/);
  });
});
