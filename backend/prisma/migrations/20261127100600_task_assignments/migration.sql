-- CreateEnum
CREATE TYPE "AssignmentRole" AS ENUM ('LEAD', 'MEMBER');

-- DropIndex
DROP INDEX "TaskSubmission_taskId_version_key";

-- AlterTable
ALTER TABLE "TaskSubmission" ADD COLUMN     "assignmentId" UUID;

-- CreateTable
CREATE TABLE "TaskAssignment" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "assignmentRole" "AssignmentRole" NOT NULL DEFAULT 'MEMBER',
    "status" "TaskStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "progressPercent" SMALLINT NOT NULL DEFAULT 0,
    "assignedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMPTZ(6),
    "lastSubmittedAt" TIMESTAMPTZ(6),
    "approvedAt" TIMESTAMPTZ(6),
    "revisionCount" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "TaskAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TaskAssignment_employeeId_status_isActive_idx" ON "TaskAssignment"("employeeId", "status", "isActive");

-- CreateIndex
CREATE INDEX "TaskAssignment_taskId_assignmentRole_idx" ON "TaskAssignment"("taskId", "assignmentRole");

-- CreateIndex
CREATE UNIQUE INDEX "TaskAssignment_taskId_employeeId_key" ON "TaskAssignment"("taskId", "employeeId");

-- CreateIndex
CREATE INDEX "TaskSubmission_assignmentId_version_idx" ON "TaskSubmission"("assignmentId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "TaskSubmission_taskId_submittedById_version_key" ON "TaskSubmission"("taskId", "submittedById", "version");

-- AddForeignKey
ALTER TABLE "TaskAssignment" ADD CONSTRAINT "TaskAssignment_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskAssignment" ADD CONSTRAINT "TaskAssignment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskSubmission" ADD CONSTRAINT "TaskSubmission_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "TaskAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Safe backfill for existing single-assignee Tasks and TaskSubmissions
INSERT INTO "TaskAssignment" (
  "id", "taskId", "employeeId", "assignmentRole", "status", "progressPercent",
  "assignedAt", "startedAt", "lastSubmittedAt", "approvedAt", "revisionCount",
  "isActive", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid(),
  t."id",
  t."assigneeId",
  'MEMBER'::"AssignmentRole",
  t."status",
  COALESCE(t."progressPercent", 0),
  t."assignedAt",
  t."startedAt",
  t."lastSubmittedAt",
  t."approvedAt",
  t."revisionCount",
  true,
  t."createdAt",
  t."updatedAt"
FROM "Task" t
WHERE NOT EXISTS (
  SELECT 1 FROM "TaskAssignment" ta
  WHERE ta."taskId" = t."id" AND ta."employeeId" = t."assigneeId"
);

UPDATE "TaskSubmission" ts
SET "assignmentId" = ta."id"
FROM "TaskAssignment" ta
WHERE ts."taskId" = ta."taskId"
  AND ts."submittedById" = ta."employeeId"
  AND ts."assignmentId" IS NULL;
