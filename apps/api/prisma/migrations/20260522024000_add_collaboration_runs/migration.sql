-- CreateTable
CREATE TABLE "collaboration_runs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "threadId" TEXT NOT NULL,
    "initiatorId" TEXT NOT NULL,
    "callbackToId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "context" TEXT,
    "triggerType" TEXT NOT NULL,
    "searchEvidenceRefs" TEXT,
    "overrideReason" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "timeoutMs" INTEGER,
    "state" TEXT NOT NULL DEFAULT 'PENDING',
    "errorMessage" TEXT,
    "canceledById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "canceledAt" DATETIME,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "collaboration_runs_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "threads" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "collaboration_runs_initiatorId_fkey" FOREIGN KEY ("initiatorId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "collaboration_runs_callbackToId_fkey" FOREIGN KEY ("callbackToId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "collaboration_runs_canceledById_fkey" FOREIGN KEY ("canceledById") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "collaboration_participants" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "collaborationId" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "invocationId" TEXT,
    "state" TEXT NOT NULL DEFAULT 'PENDING',
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    CONSTRAINT "collaboration_participants_collaborationId_fkey" FOREIGN KEY ("collaborationId") REFERENCES "collaboration_runs" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "collaboration_participants_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "collaboration_participants_invocationId_fkey" FOREIGN KEY ("invocationId") REFERENCES "agent_invocations" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- RedefineTable
CREATE TABLE "new_agent_invocations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "threadId" TEXT NOT NULL,
    "agentUserId" TEXT NOT NULL,
    "sourceMessageId" TEXT NOT NULL,
    "collaborationId" TEXT,
    "parentInvocationId" TEXT,
    "rootInvocationId" TEXT NOT NULL,
    "depth" INTEGER NOT NULL DEFAULT 0,
    "origin" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'PENDING',
    "placeholderMessageId" TEXT,
    "errorMessageId" TEXT,
    "triggerUserId" TEXT,
    "canceledById" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    CONSTRAINT "agent_invocations_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "threads" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "agent_invocations_agentUserId_fkey" FOREIGN KEY ("agentUserId") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "agent_invocations_sourceMessageId_fkey" FOREIGN KEY ("sourceMessageId") REFERENCES "messages" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "agent_invocations_collaborationId_fkey" FOREIGN KEY ("collaborationId") REFERENCES "collaboration_runs" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "agent_invocations_placeholderMessageId_fkey" FOREIGN KEY ("placeholderMessageId") REFERENCES "messages" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "agent_invocations_errorMessageId_fkey" FOREIGN KEY ("errorMessageId") REFERENCES "messages" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "agent_invocations_triggerUserId_fkey" FOREIGN KEY ("triggerUserId") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "agent_invocations_canceledById_fkey" FOREIGN KEY ("canceledById") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "agent_invocations_parentInvocationId_fkey" FOREIGN KEY ("parentInvocationId") REFERENCES "agent_invocations" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

INSERT INTO "new_agent_invocations" ("id", "threadId", "agentUserId", "sourceMessageId", "parentInvocationId", "rootInvocationId", "depth", "origin", "state", "placeholderMessageId", "errorMessageId", "triggerUserId", "canceledById", "idempotencyKey", "errorMessage", "createdAt", "startedAt", "finishedAt")
SELECT "id", "threadId", "agentUserId", "sourceMessageId", "parentInvocationId", "rootInvocationId", "depth", "origin", "state", "placeholderMessageId", "errorMessageId", "triggerUserId", "canceledById", "idempotencyKey", "errorMessage", "createdAt", "startedAt", "finishedAt"
FROM "agent_invocations";

DROP TABLE "agent_invocations";
ALTER TABLE "new_agent_invocations" RENAME TO "agent_invocations";

CREATE UNIQUE INDEX "collaboration_runs_threadId_initiatorId_idempotencyKey_key" ON "collaboration_runs"("threadId", "initiatorId", "idempotencyKey");
CREATE INDEX "collaboration_runs_threadId_state_createdAt_idx" ON "collaboration_runs"("threadId", "state", "createdAt");
CREATE INDEX "collaboration_runs_initiatorId_createdAt_idx" ON "collaboration_runs"("initiatorId", "createdAt");
CREATE UNIQUE INDEX "collaboration_participants_collaborationId_targetUserId_key" ON "collaboration_participants"("collaborationId", "targetUserId");
CREATE INDEX "collaboration_participants_collaborationId_state_createdAt_idx" ON "collaboration_participants"("collaborationId", "state", "createdAt");
CREATE UNIQUE INDEX "collaboration_participants_invocationId_key" ON "collaboration_participants"("invocationId");
CREATE UNIQUE INDEX "agent_invocations_idempotencyKey_key" ON "agent_invocations"("idempotencyKey");
CREATE INDEX "agent_invocations_threadId_createdAt_idx" ON "agent_invocations"("threadId", "createdAt");
CREATE INDEX "agent_invocations_agentUserId_state_createdAt_idx" ON "agent_invocations"("agentUserId", "state", "createdAt");
CREATE INDEX "agent_invocations_sourceMessageId_idx" ON "agent_invocations"("sourceMessageId");
CREATE INDEX "agent_invocations_parentInvocationId_idx" ON "agent_invocations"("parentInvocationId");
CREATE INDEX "agent_invocations_collaborationId_idx" ON "agent_invocations"("collaborationId");
