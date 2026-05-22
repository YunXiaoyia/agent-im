-- AlterTable
ALTER TABLE "agent_invocations" ADD COLUMN "handoffDigest" TEXT;
ALTER TABLE "agent_invocations" ADD COLUMN "resultDigest" TEXT;

-- AlterTable
ALTER TABLE "collaboration_runs" ADD COLUMN "handoffDigest" TEXT;

-- AlterTable
ALTER TABLE "collaboration_participants" ADD COLUMN "handoffDigest" TEXT;
ALTER TABLE "collaboration_participants" ADD COLUMN "resultDigest" TEXT;
