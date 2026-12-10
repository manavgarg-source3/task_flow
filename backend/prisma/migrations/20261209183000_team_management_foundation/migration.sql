-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'TEAM_CREATED';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'TEAM_UPDATED';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'TEAM_DEACTIVATED';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'TEAM_REACTIVATED';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'TEAM_MEMBER_ADDED';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'TEAM_MEMBER_REMOVED';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'TEAM_LEAD_APPOINTED';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'TEAM_LEAD_CHANGED';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'TEAM_LEAD_CLEARED';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'PRIMARY_TEAM_CHANGED';

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TEAM_MEMBER_ADDED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TEAM_MEMBER_REMOVED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TEAM_LEAD_APPOINTED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TEAM_LEAD_CHANGED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TEAM_STATUS_CHANGED';

-- CreateEnum
CREATE TYPE "TeamStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "TeamMembershipEventType" AS ENUM (
    'TEAM_CREATED',
    'TEAM_UPDATED',
    'TEAM_DEACTIVATED',
    'TEAM_REACTIVATED',
    'MEMBER_ADDED',
    'MEMBER_REMOVED',
    'PRIMARY_SET',
    'PRIMARY_CLEARED',
    'LEAD_APPOINTED',
    'LEAD_CHANGED',
    'LEAD_CLEARED'
);

-- AlterTable
ALTER TABLE "TaskActivity" ADD COLUMN "teamId" UUID;

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN "teamId" UUID;

-- CreateTable
CREATE TABLE "Team" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    "name" VARCHAR(120) NOT NULL,
    "normalizedName" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "status" "TeamStatus" NOT NULL DEFAULT 'ACTIVE',
    "leadEmployeeId" UUID,
    "createdById" UUID NOT NULL,
    "deactivatedById" UUID,
    "deactivatedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamMembership" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    "teamId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "joinedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMPTZ(6),
    "addedById" UUID NOT NULL,
    "removedById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "TeamMembership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamMembershipEvent" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    "teamId" UUID NOT NULL,
    "employeeId" UUID,
    "membershipId" UUID,
    "actorId" UUID NOT NULL,
    "eventType" "TeamMembershipEventType" NOT NULL,
    "previousValue" VARCHAR(255),
    "newValue" VARCHAR(255),
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamMembershipEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TaskActivity_teamId_createdAt_idx" ON "TaskActivity"("teamId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Notification_teamId_idx" ON "Notification"("teamId");

-- CreateIndex
CREATE UNIQUE INDEX "Team_organizationId_normalizedName_key" ON "Team"("organizationId", "normalizedName");

-- CreateIndex
CREATE INDEX "Team_organizationId_status_name_idx" ON "Team"("organizationId", "status", "name");

-- CreateIndex
CREATE INDEX "Team_leadEmployeeId_idx" ON "Team"("leadEmployeeId");

-- CreateIndex
CREATE INDEX "Team_createdById_idx" ON "Team"("createdById");

-- CreateIndex
CREATE INDEX "TeamMembership_teamId_isActive_idx" ON "TeamMembership"("teamId", "isActive");

-- CreateIndex
CREATE INDEX "TeamMembership_employeeId_isActive_idx" ON "TeamMembership"("employeeId", "isActive");

-- CreateIndex
CREATE INDEX "TeamMembership_employeeId_joinedAt_idx" ON "TeamMembership"("employeeId", "joinedAt" DESC);

-- Partial Unique Indexes & Integrity Constraints for TeamMembership
CREATE UNIQUE INDEX "TeamMembership_teamId_employeeId_active_key"
    ON "TeamMembership"("teamId", "employeeId")
    WHERE "isActive" = true;

CREATE UNIQUE INDEX "TeamMembership_employeeId_primary_active_key"
    ON "TeamMembership"("employeeId")
    WHERE "isActive" = true AND "isPrimary" = true;

ALTER TABLE "TeamMembership"
    ADD CONSTRAINT "TeamMembership_active_state_consistency"
    CHECK (
        ("isActive" = true AND "removedAt" IS NULL AND "removedById" IS NULL)
        OR
        ("isActive" = false AND "isPrimary" = false AND "removedAt" IS NOT NULL)
    );

-- CreateIndex
CREATE INDEX "TeamMembershipEvent_teamId_createdAt_idx" ON "TeamMembershipEvent"("teamId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "TeamMembershipEvent_employeeId_createdAt_idx" ON "TeamMembershipEvent"("employeeId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "TeamMembershipEvent_organizationId_createdAt_idx" ON "TeamMembershipEvent"("organizationId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "TaskActivity" ADD CONSTRAINT "TaskActivity_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_leadEmployeeId_fkey" FOREIGN KEY ("leadEmployeeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_deactivatedById_fkey" FOREIGN KEY ("deactivatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMembership" ADD CONSTRAINT "TeamMembership_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMembership" ADD CONSTRAINT "TeamMembership_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMembership" ADD CONSTRAINT "TeamMembership_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMembership" ADD CONSTRAINT "TeamMembership_removedById_fkey" FOREIGN KEY ("removedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMembershipEvent" ADD CONSTRAINT "TeamMembershipEvent_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMembershipEvent" ADD CONSTRAINT "TeamMembershipEvent_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMembershipEvent" ADD CONSTRAINT "TeamMembershipEvent_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "TeamMembership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMembershipEvent" ADD CONSTRAINT "TeamMembershipEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
