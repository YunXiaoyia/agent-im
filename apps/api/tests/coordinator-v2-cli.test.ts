import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

function runCli(args: string[]) {
  const output = execFileSync('pnpm', ['--silent', '--filter', 'api', 'v2:run', ...args], {
    cwd: process.cwd().replace(/\/apps\/api$/, ''),
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'test', VITEST: '1' },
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
});
