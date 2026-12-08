-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ActivityType" ADD VALUE 'EMPLOYEE_CREATED';
ALTER TYPE "ActivityType" ADD VALUE 'EMPLOYEE_ACTIVATED';
ALTER TYPE "ActivityType" ADD VALUE 'EMPLOYEE_DEACTIVATED';
ALTER TYPE "ActivityType" ADD VALUE 'EMPLOYEE_PROFILE_UPDATED';

-- AlterTable
ALTER TABLE "TaskActivity" ADD COLUMN     "targetUserId" UUID,
ALTER COLUMN "taskId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "TaskActivity_targetUserId_createdAt_idx" ON "TaskActivity"("targetUserId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "TaskActivity" ADD CONSTRAINT "TaskActivity_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
