export const coordinatorV2FixtureIds = {
  runId: 'run_v2_mock_001',
  parentTaskId: 'mock_parent_001',
  workerTaskIds: ['worker_v2_research_001', 'worker_v2_implementation_001', 'worker_v2_validation_001'],
  backendTaskIds: ['mock_backend_research_001', 'mock_backend_implementation_001', 'mock_backend_validation_001'],
  gateId: 'gate_v2_missing_info_001',
  finalReportDocumentId: 'doc_v2_final_report_001',
} as const;

export const coordinatorV2MockQuestion = 'Implement a terminal-first SDD coordinator V2';

export const coordinatorV2MockDocumentPaths = {
  root: 'artifacts/coordinator-v2/run_v2_mock_001',
  spec: 'artifacts/coordinator-v2/run_v2_mock_001/spec.md',
  plan: 'artifacts/coordinator-v2/run_v2_mock_001/plan.md',
  tasks: 'artifacts/coordinator-v2/run_v2_mock_001/tasks.md',
  finalReport: 'artifacts/coordinator-v2/run_v2_mock_001/final-report.md',
} as const;

export const coordinatorV2MockWorkerPlans = [
  {
    id: coordinatorV2FixtureIds.workerTaskIds[0],
    backendTaskId: coordinatorV2FixtureIds.backendTaskIds[0],
    sequence: 1,
    title: 'Research requirements',
    role: 'research',
    assignee: 'worker-research',
    provider: 'mock',
    dependsOn: [],
  },
  {
    id: coordinatorV2FixtureIds.workerTaskIds[1],
    backendTaskId: coordinatorV2FixtureIds.backendTaskIds[1],
    sequence: 2,
    title: 'Implement coordinator changes',
    role: 'implementation',
    assignee: 'worker-implementation',
    provider: 'mock',
    dependsOn: [],
  },
  {
    id: coordinatorV2FixtureIds.workerTaskIds[2],
    backendTaskId: coordinatorV2FixtureIds.backendTaskIds[2],
    sequence: 3,
    title: 'Validate SDD outputs',
    role: 'validation',
    assignee: 'worker-validation',
    provider: 'mock',
    dependsOn: [coordinatorV2FixtureIds.workerTaskIds[1]],
  },
] as const;

export const coordinatorV2MockProviderUsage = {
  requested: ['mock'],
  primaryProvider: 'mock',
  actualProvider: 'mock',
  fallbackAllowed: false,
  fallbackState: 'NONE',
} as const;
