-- CreateTable
CREATE TABLE "run_workspaces" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "collaborationId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "workroomThreadId" TEXT,
    "relativePath" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'ACTIVE',
    "metadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "run_workspaces_collaborationId_fkey" FOREIGN KEY ("collaborationId") REFERENCES "collaboration_runs" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "run_workspaces_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "threads" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "run_workspace_permissions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "agentUserId" TEXT NOT NULL,
    "participantId" TEXT,
    "canRead" BOOLEAN NOT NULL DEFAULT true,
    "canWrite" BOOLEAN NOT NULL DEFAULT true,
    "canExecute" BOOLEAN NOT NULL DEFAULT false,
    "commandAllowlist" TEXT,
    "grantedById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "run_workspace_permissions_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "run_workspaces" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "run_workspace_permissions_agentUserId_fkey" FOREIGN KEY ("agentUserId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "run_workspace_permissions_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "collaboration_participants" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "run_workspace_permissions_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "run_workspace_file_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "actorId" TEXT,
    "agentUserId" TEXT,
    "invocationId" TEXT,
    "participantId" TEXT,
    "messageId" TEXT,
    "artifactId" TEXT,
    "artifactVersionId" TEXT,
    "path" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "contentType" TEXT,
    "size" INTEGER,
    "checksum" TEXT,
    "success" BOOLEAN NOT NULL DEFAULT true,
    "errorMessage" TEXT,
    "metadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "run_workspace_file_events_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "run_workspaces" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "run_workspace_file_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "run_workspace_file_events_agentUserId_fkey" FOREIGN KEY ("agentUserId") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "run_workspace_file_events_invocationId_fkey" FOREIGN KEY ("invocationId") REFERENCES "agent_invocations" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "run_workspace_file_events_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "collaboration_participants" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "run_workspace_file_events_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "run_workspace_file_events_artifactId_fkey" FOREIGN KEY ("artifactId") REFERENCES "artifacts" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "run_workspace_file_events_artifactVersionId_fkey" FOREIGN KEY ("artifactVersionId") REFERENCES "artifact_versions" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "run_workspace_executions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "agentUserId" TEXT NOT NULL,
    "invocationId" TEXT,
    "participantId" TEXT,
    "command" TEXT NOT NULL,
    "args" TEXT,
    "cwd" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "exitCode" INTEGER,
    "stdout" TEXT,
    "stderr" TEXT,
    "durationMs" INTEGER,
    "timeoutMs" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    CONSTRAINT "run_workspace_executions_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "run_workspaces" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "run_workspace_executions_agentUserId_fkey" FOREIGN KEY ("agentUserId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "run_workspace_executions_invocationId_fkey" FOREIGN KEY ("invocationId") REFERENCES "agent_invocations" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "run_workspace_executions_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "collaboration_participants" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "run_workspaces_collaborationId_key" ON "run_workspaces"("collaborationId");

-- CreateIndex
CREATE UNIQUE INDEX "run_workspaces_relativePath_key" ON "run_workspaces"("relativePath");

-- CreateIndex
CREATE INDEX "run_workspaces_threadId_createdAt_idx" ON "run_workspaces"("threadId", "createdAt");

-- CreateIndex
CREATE INDEX "run_workspaces_workroomThreadId_idx" ON "run_workspaces"("workroomThreadId");

-- CreateIndex
CREATE UNIQUE INDEX "run_workspace_permissions_workspaceId_agentUserId_key" ON "run_workspace_permissions"("workspaceId", "agentUserId");

-- CreateIndex
CREATE INDEX "run_workspace_permissions_agentUserId_createdAt_idx" ON "run_workspace_permissions"("agentUserId", "createdAt");

-- CreateIndex
CREATE INDEX "run_workspace_permissions_participantId_idx" ON "run_workspace_permissions"("participantId");

-- CreateIndex
CREATE INDEX "run_workspace_file_events_workspaceId_path_createdAt_idx" ON "run_workspace_file_events"("workspaceId", "path", "createdAt");

-- CreateIndex
CREATE INDEX "run_workspace_file_events_invocationId_idx" ON "run_workspace_file_events"("invocationId");

-- CreateIndex
CREATE INDEX "run_workspace_file_events_participantId_idx" ON "run_workspace_file_events"("participantId");

-- CreateIndex
CREATE INDEX "run_workspace_file_events_artifactId_idx" ON "run_workspace_file_events"("artifactId");

-- CreateIndex
CREATE INDEX "run_workspace_executions_workspaceId_createdAt_idx" ON "run_workspace_executions"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "run_workspace_executions_agentUserId_createdAt_idx" ON "run_workspace_executions"("agentUserId", "createdAt");

-- CreateIndex
CREATE INDEX "run_workspace_executions_invocationId_idx" ON "run_workspace_executions"("invocationId");

-- CreateIndex
CREATE INDEX "run_workspace_executions_participantId_idx" ON "run_workspace_executions"("participantId");
