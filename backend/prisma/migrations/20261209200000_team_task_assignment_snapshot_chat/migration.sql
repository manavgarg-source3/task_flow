-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'TEAM_TASK_BATCH_CREATED';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'TEAM_TASK_BATCH_CANCELLED';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'TASK_PARTICIPANT_REMOVED';

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'INDIVIDUAL_TASK_ASSIGNED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'COLLABORATIVE_TASK_ASSIGNED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TASK_BATCH_CANCELLED';

-- CreateEnum
CREATE TYPE "AssignmentTargetType" AS ENUM ('INDIVIDUAL_EMPLOYEE', 'MULTIPLE_EMPLOYEES', 'ENTIRE_TEAM');

-- CreateEnum
CREATE TYPE "TaskExecutionMode" AS ENUM ('SINGLE', 'COLLABORATIVE', 'INDIVIDUAL');

-- CreateTable
CREATE TABLE "TaskAssignmentGroup" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    "targetType" "AssignmentTargetType" NOT NULL,
    "executionMode" "TaskExecutionMode" NOT NULL,
    "sourceTeamId" UUID,
    "sourceTeamName" VARCHAR(120),
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT NOT NULL,
    "priority" "TaskPriority" NOT NULL DEFAULT 'MEDIUM',
    "startDate" TIMESTAMPTZ(6) NOT NULL,
    "submissionDeadline" TIMESTAMPTZ(6) NOT NULL,
    "taskLeadId" UUID,
    "createdById" UUID NOT NULL,
    "statusSnapshotAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMPTZ(6),
    "cancellationReason" TEXT,
    "clientRequestId" VARCHAR(64),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "TaskAssignmentGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamMembershipSnapshot" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    "assignmentGroupId" UUID NOT NULL,
    "teamId" UUID,
    "teamNameAtAssignment" VARCHAR(120),
    "membershipId" UUID,
    "employeeId" UUID NOT NULL,
    "taskId" UUID,
    "taskRole" "AssignmentRole" NOT NULL DEFAULT 'MEMBER',
    "wasTeamLeadAtAssignment" BOOLEAN NOT NULL DEFAULT false,
    "isActiveParticipant" BOOLEAN NOT NULL DEFAULT true,
    "removedFromTaskAt" TIMESTAMPTZ(6),
    "removedFromTaskById" UUID,
    "createdById" UUID NOT NULL,
    "capturedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamMembershipSnapshot_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Task"
    ADD COLUMN "assignmentGroupId" UUID,
    ADD COLUMN "executionMode" "TaskExecutionMode" NOT NULL DEFAULT 'SINGLE',
    ADD COLUMN "sourceTeamId" UUID,
    ADD COLUMN "sourceTeamName" VARCHAR(120);

-- AlterTable
ALTER TABLE "TaskActivity" ADD COLUMN "assignmentGroupId" UUID;

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN "assignmentGroupId" UUID;

-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN "assignmentGroupId" UUID;

-- Update Conversation link consistency constraint to allow TASK discussion per taskId OR assignmentGroupId (never standalone)
ALTER TABLE "Conversation" DROP CONSTRAINT IF EXISTS "Conversation_type_link_consistency";
ALTER TABLE "Conversation"
ADD CONSTRAINT "Conversation_type_link_consistency"
CHECK (
  ("type" = 'DIRECT' AND "taskId" IS NULL AND "assignmentGroupId" IS NULL AND "directPairKey" IS NOT NULL)
  OR (
    "type" = 'TASK'
    AND "directPairKey" IS NULL
    AND (
      ("taskId" IS NOT NULL AND "assignmentGroupId" IS NULL)
      OR ("taskId" IS NULL AND "assignmentGroupId" IS NOT NULL)
    )
  )
);

-- CreateIndex
CREATE UNIQUE INDEX "TaskAssignmentGroup_clientRequestId_key" ON "TaskAssignmentGroup"("clientRequestId");
CREATE INDEX "TaskAssignmentGroup_organizationId_createdAt_idx" ON "TaskAssignmentGroup"("organizationId", "createdAt" DESC);
CREATE INDEX "TaskAssignmentGroup_sourceTeamId_executionMode_idx" ON "TaskAssignmentGroup"("sourceTeamId", "executionMode");
CREATE INDEX "TaskAssignmentGroup_createdById_idx" ON "TaskAssignmentGroup"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "TeamMembershipSnapshot_assignmentGroupId_employeeId_key" ON "TeamMembershipSnapshot"("assignmentGroupId", "employeeId");
CREATE INDEX "TeamMembershipSnapshot_employeeId_isActiveParticipant_idx" ON "TeamMembershipSnapshot"("employeeId", "isActiveParticipant");
CREATE INDEX "TeamMembershipSnapshot_taskId_idx" ON "TeamMembershipSnapshot"("taskId");
CREATE INDEX "TeamMembershipSnapshot_teamId_idx" ON "TeamMembershipSnapshot"("teamId");

-- CreateIndex
CREATE INDEX "Task_assignmentGroupId_idx" ON "Task"("assignmentGroupId");
CREATE INDEX "Task_sourceTeamId_executionMode_idx" ON "Task"("sourceTeamId", "executionMode");
CREATE INDEX "TaskActivity_assignmentGroupId_createdAt_idx" ON "TaskActivity"("assignmentGroupId", "createdAt" DESC);
CREATE INDEX "Notification_assignmentGroupId_idx" ON "Notification"("assignmentGroupId");
CREATE UNIQUE INDEX "Conversation_assignmentGroupId_key" ON "Conversation"("assignmentGroupId");

-- AddForeignKey
ALTER TABLE "TaskAssignmentGroup" ADD CONSTRAINT "TaskAssignmentGroup_sourceTeamId_fkey" FOREIGN KEY ("sourceTeamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TaskAssignmentGroup" ADD CONSTRAINT "TaskAssignmentGroup_taskLeadId_fkey" FOREIGN KEY ("taskLeadId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TaskAssignmentGroup" ADD CONSTRAINT "TaskAssignmentGroup_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TeamMembershipSnapshot" ADD CONSTRAINT "TeamMembershipSnapshot_assignmentGroupId_fkey" FOREIGN KEY ("assignmentGroupId") REFERENCES "TaskAssignmentGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TeamMembershipSnapshot" ADD CONSTRAINT "TeamMembershipSnapshot_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TeamMembershipSnapshot" ADD CONSTRAINT "TeamMembershipSnapshot_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "TeamMembership"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TeamMembershipSnapshot" ADD CONSTRAINT "TeamMembershipSnapshot_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TeamMembershipSnapshot" ADD CONSTRAINT "TeamMembershipSnapshot_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TeamMembershipSnapshot" ADD CONSTRAINT "TeamMembershipSnapshot_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TeamMembershipSnapshot" ADD CONSTRAINT "TeamMembershipSnapshot_removedFromTaskById_fkey" FOREIGN KEY ("removedFromTaskById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Task" ADD CONSTRAINT "Task_assignmentGroupId_fkey" FOREIGN KEY ("assignmentGroupId") REFERENCES "TaskAssignmentGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Task" ADD CONSTRAINT "Task_sourceTeamId_fkey" FOREIGN KEY ("sourceTeamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TaskActivity" ADD CONSTRAINT "TaskActivity_assignmentGroupId_fkey" FOREIGN KEY ("assignmentGroupId") REFERENCES "TaskAssignmentGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_assignmentGroupId_fkey" FOREIGN KEY ("assignmentGroupId") REFERENCES "TaskAssignmentGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_assignmentGroupId_fkey" FOREIGN KEY ("assignmentGroupId") REFERENCES "TaskAssignmentGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
