-- AlterTable
ALTER TABLE "collaboration_runs" ADD COLUMN "workroomThreadId" TEXT;

-- CreateIndex
CREATE INDEX "collaboration_runs_workroomThreadId_idx" ON "collaboration_runs"("workroomThreadId");
