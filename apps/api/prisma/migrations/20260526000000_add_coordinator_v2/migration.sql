-- CreateTable
CREATE TABLE "coordinator_runs_v2" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "createdById" TEXT,
    "question" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "providerListJson" TEXT NOT NULL,
    "primaryProvider" TEXT NOT NULL,
    "fallbackAllowed" BOOLEAN NOT NULL DEFAULT false,
    "fallbackState" TEXT NOT NULL DEFAULT 'NONE',
    "interactiveDefault" BOOLEAN NOT NULL DEFAULT true,
    "currentRound" INTEGER NOT NULL DEFAULT 1,
    "executionBackend" TEXT NOT NULL DEFAULT 'mock',
    "backendParentTaskId" TEXT,
    "sddDocumentRoot" TEXT,
    "finalReportDocumentId" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "blockedReason" TEXT,
    "conflictSummary" TEXT,
    "canceledById" TEXT,
    "timeoutMs" INTEGER,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "canceledAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "coordinator_runs_v2_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "coordinator_runs_v2_canceledById_fkey" FOREIGN KEY ("canceledById") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "run_messages_v2" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "round" INTEGER NOT NULL DEFAULT 1,
    "metadataJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "run_messages_v2_runId_fkey" FOREIGN KEY ("runId") REFERENCES "coordinator_runs_v2" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "sdd_documents" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "content" TEXT,
    "contentPath" TEXT,
    "artifactId" TEXT,
    "provenanceJson" TEXT,
    "validationJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "sdd_documents_runId_fkey" FOREIGN KEY ("runId") REFERENCES "coordinator_runs_v2" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "worker_tasks_v2" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "brief" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "assignee" TEXT,
    "provider" TEXT NOT NULL,
    "actualProvider" TEXT,
    "fallbackUsed" BOOLEAN NOT NULL DEFAULT false,
    "fallbackReason" TEXT,
    "state" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "dependsOnJson" TEXT,
    "backendTaskId" TEXT,
    "backendStatus" TEXT,
    "backendSummary" TEXT,
    "resultSummary" TEXT,
    "resultJson" TEXT,
    "blockedReason" TEXT,
    "failureReason" TEXT,
    "errorCode" TEXT,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "worker_tasks_v2_runId_fkey" FOREIGN KEY ("runId") REFERENCES "coordinator_runs_v2" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "human_gates_v2" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "workerTaskId" TEXT,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "question" TEXT NOT NULL,
    "context" TEXT,
    "optionsJson" TEXT,
    "riskLevel" TEXT NOT NULL DEFAULT 'LOW',
    "answerText" TEXT,
    "answeredById" TEXT,
    "answeredAt" DATETIME,
    "continuationJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "human_gates_v2_runId_fkey" FOREIGN KEY ("runId") REFERENCES "coordinator_runs_v2" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "human_gates_v2_workerTaskId_fkey" FOREIGN KEY ("workerTaskId") REFERENCES "worker_tasks_v2" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "human_gates_v2_answeredById_fkey" FOREIGN KEY ("answeredById") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "hermes_backend_task_mappings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "workerTaskId" TEXT,
    "humanGateId" TEXT,
    "backend" TEXT NOT NULL,
    "backendTaskId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "assignee" TEXT,
    "parentBackendTaskId" TEXT,
    "metadataJson" TEXT,
    "lastSyncedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "hermes_backend_task_mappings_runId_fkey" FOREIGN KEY ("runId") REFERENCES "coordinator_runs_v2" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "hermes_backend_task_mappings_workerTaskId_fkey" FOREIGN KEY ("workerTaskId") REFERENCES "worker_tasks_v2" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "hermes_backend_task_mappings_humanGateId_fkey" FOREIGN KEY ("humanGateId") REFERENCES "human_gates_v2" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "run_logs_v2" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "workerTaskId" TEXT,
    "humanGateId" TEXT,
    "backendTaskId" TEXT,
    "stage" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "provider" TEXT,
    "message" TEXT NOT NULL,
    "errorCode" TEXT,
    "metadataJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "run_logs_v2_runId_fkey" FOREIGN KEY ("runId") REFERENCES "coordinator_runs_v2" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "run_logs_v2_workerTaskId_fkey" FOREIGN KEY ("workerTaskId") REFERENCES "worker_tasks_v2" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "run_logs_v2_humanGateId_fkey" FOREIGN KEY ("humanGateId") REFERENCES "human_gates_v2" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "coordinator_runs_v2_state_createdAt_idx" ON "coordinator_runs_v2"("state", "createdAt");

-- CreateIndex
CREATE INDEX "coordinator_runs_v2_createdById_createdAt_idx" ON "coordinator_runs_v2"("createdById", "createdAt");

-- CreateIndex
CREATE INDEX "coordinator_runs_v2_executionBackend_backendParentTaskId_idx" ON "coordinator_runs_v2"("executionBackend", "backendParentTaskId");

-- CreateIndex
CREATE INDEX "run_messages_v2_runId_createdAt_idx" ON "run_messages_v2"("runId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "sdd_documents_runId_type_version_key" ON "sdd_documents"("runId", "type", "version");

-- CreateIndex
CREATE INDEX "sdd_documents_runId_type_status_idx" ON "sdd_documents"("runId", "type", "status");

-- CreateIndex
CREATE UNIQUE INDEX "worker_tasks_v2_runId_sequence_key" ON "worker_tasks_v2"("runId", "sequence");

-- CreateIndex
CREATE INDEX "worker_tasks_v2_runId_state_createdAt_idx" ON "worker_tasks_v2"("runId", "state", "createdAt");

-- CreateIndex
CREATE INDEX "worker_tasks_v2_backendTaskId_idx" ON "worker_tasks_v2"("backendTaskId");

-- CreateIndex
CREATE INDEX "human_gates_v2_runId_status_createdAt_idx" ON "human_gates_v2"("runId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "human_gates_v2_workerTaskId_idx" ON "human_gates_v2"("workerTaskId");

-- CreateIndex
CREATE UNIQUE INDEX "hermes_backend_task_mappings_backend_backendTaskId_key" ON "hermes_backend_task_mappings"("backend", "backendTaskId");

-- CreateIndex
CREATE INDEX "hermes_backend_task_mappings_runId_role_createdAt_idx" ON "hermes_backend_task_mappings"("runId", "role", "createdAt");

-- CreateIndex
CREATE INDEX "hermes_backend_task_mappings_workerTaskId_idx" ON "hermes_backend_task_mappings"("workerTaskId");

-- CreateIndex
CREATE INDEX "hermes_backend_task_mappings_humanGateId_idx" ON "hermes_backend_task_mappings"("humanGateId");

-- CreateIndex
CREATE INDEX "run_logs_v2_runId_createdAt_idx" ON "run_logs_v2"("runId", "createdAt");

-- CreateIndex
CREATE INDEX "run_logs_v2_runId_level_createdAt_idx" ON "run_logs_v2"("runId", "level", "createdAt");

-- CreateIndex
CREATE INDEX "run_logs_v2_workerTaskId_idx" ON "run_logs_v2"("workerTaskId");

-- CreateIndex
CREATE INDEX "run_logs_v2_humanGateId_idx" ON "run_logs_v2"("humanGateId");
