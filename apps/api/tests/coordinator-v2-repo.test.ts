import { describe, expect, it } from 'vitest';
import { createCoordinatorRunV2, getCoordinatorRunV2Status } from '../src/services/coordinator-v2/coordinator-v2-service';
import { listRunLogsV2 } from '../src/services/coordinator-v2/coordinator-v2-logs';
import { listRunMessagesV2 } from '../src/services/coordinator-v2/coordinator-v2-messages';

describe('Coordinator V2 repository persistence', () => {
  it('persists run, messages, documents, worker tasks, backend mappings, logs, and document paths', async () => {
    const { run } = await createCoordinatorRunV2({
      question: 'Persist repository records for V2',
      backend: 'mock',
      providers: ['mock'],
      interactive: false,
    });

    const status = await getCoordinatorRunV2Status(run.id);
    expect(status.id).toBe(run.id);
    expect(status.documents).toHaveLength(4);
    expect(status.documents.every((document) => document.contentPath?.startsWith(`artifacts/coordinator-v2/${run.id}`))).toBe(true);
    expect(status.documents.find((document) => document.type === 'FINAL_REPORT')?.contentPath).toContain('final-report.md');
    expect(status.workerTasks).toHaveLength(3);
    expect(status.backendMappings.length).toBeGreaterThanOrEqual(4);
    expect(status.finalReportDocumentId).toBeTruthy();

    const messages = await listRunMessagesV2(run.id);
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toContain('Persist repository records');

    const logs = await listRunLogsV2(run.id);
    expect(logs.map((log) => log.event)).toContain('coordinator_v2.run.created');
  });
});
