-- AlterTable
ALTER TABLE "messages" ADD COLUMN "requestKey" TEXT;

-- CreateTable
CREATE TABLE "agent_invocations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "threadId" TEXT NOT NULL,
    "agentUserId" TEXT NOT NULL,
    "sourceMessageId" TEXT NOT NULL,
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
    CONSTRAINT "agent_invocations_placeholderMessageId_fkey" FOREIGN KEY ("placeholderMessageId") REFERENCES "messages" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "agent_invocations_errorMessageId_fkey" FOREIGN KEY ("errorMessageId") REFERENCES "messages" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "agent_invocations_triggerUserId_fkey" FOREIGN KEY ("triggerUserId") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "agent_invocations_canceledById_fkey" FOREIGN KEY ("canceledById") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "agent_invocations_parentInvocationId_fkey" FOREIGN KEY ("parentInvocationId") REFERENCES "agent_invocations" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "agent_invocations_idempotencyKey_key" ON "agent_invocations"("idempotencyKey");

-- CreateIndex
CREATE INDEX "agent_invocations_threadId_createdAt_idx" ON "agent_invocations"("threadId", "createdAt");

-- CreateIndex
CREATE INDEX "agent_invocations_agentUserId_state_createdAt_idx" ON "agent_invocations"("agentUserId", "state", "createdAt");

-- CreateIndex
CREATE INDEX "agent_invocations_sourceMessageId_idx" ON "agent_invocations"("sourceMessageId");

-- CreateIndex
CREATE INDEX "agent_invocations_parentInvocationId_idx" ON "agent_invocations"("parentInvocationId");

-- CreateIndex
CREATE UNIQUE INDEX "messages_threadId_senderId_requestKey_key" ON "messages"("threadId", "senderId", "requestKey");
