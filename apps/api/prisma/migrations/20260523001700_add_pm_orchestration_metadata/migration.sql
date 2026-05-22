-- AlterTable
ALTER TABLE "collaboration_runs" ADD COLUMN "plan" TEXT;
ALTER TABLE "collaboration_runs" ADD COLUMN "dispatchStrategy" TEXT NOT NULL DEFAULT 'parallel';

-- AlterTable
ALTER TABLE "collaboration_participants" ADD COLUMN "role" TEXT;
ALTER TABLE "collaboration_participants" ADD COLUMN "taskTitle" TEXT;
ALTER TABLE "collaboration_participants" ADD COLUMN "taskPrompt" TEXT;
ALTER TABLE "collaboration_participants" ADD COLUMN "priority" TEXT NOT NULL DEFAULT 'NORMAL';
ALTER TABLE "collaboration_participants" ADD COLUMN "dependsOn" TEXT;

-- CreateTable
CREATE TABLE "collaboration_conflicts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "collaborationId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "subjectKey" TEXT NOT NULL,
    "participantIds" TEXT NOT NULL,
    "details" TEXT,
    "state" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" DATETIME,
    CONSTRAINT "collaboration_conflicts_collaborationId_fkey" FOREIGN KEY ("collaborationId") REFERENCES "collaboration_runs" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "collaboration_conflicts_collaborationId_type_subjectKey_key" ON "collaboration_conflicts"("collaborationId", "type", "subjectKey");

-- CreateIndex
CREATE INDEX "collaboration_conflicts_collaborationId_state_createdAt_idx" ON "collaboration_conflicts"("collaborationId", "state", "createdAt");
