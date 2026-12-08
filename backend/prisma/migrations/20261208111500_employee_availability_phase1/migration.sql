-- CreateEnum
CREATE TYPE "AvailabilityStatus" AS ENUM ('UNCONFIRMED', 'AVAILABLE', 'ON_BREAK');

-- CreateEnum
CREATE TYPE "ConnectionPresenceStatus" AS ENUM ('ONLINE', 'OFFLINE');

-- CreateEnum
CREATE TYPE "BreakType" AS ENUM ('LUNCH', 'TEA_BREAK', 'PERSONAL', 'OTHER');

-- CreateEnum
CREATE TYPE "BreakSessionStatus" AS ENUM ('ACTIVE', 'COMPLETED');

-- CreateEnum
CREATE TYPE "AvailabilityEventType" AS ENUM ('AVAILABILITY_INITIALIZED', 'MARKED_AVAILABLE', 'BREAK_STARTED', 'BREAK_ENDED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "organizationId" UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001';

-- CreateTable
CREATE TABLE "EmployeeAvailability" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "AvailabilityStatus" NOT NULL DEFAULT 'UNCONFIRMED',
    "activeBreakId" UUID,
    "connectionStatus" "ConnectionPresenceStatus" NOT NULL DEFAULT 'OFFLINE',
    "lastSeenAt" TIMESTAMPTZ(6),
    "statusUpdatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "EmployeeAvailability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeBreakSession" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "breakType" "BreakType" NOT NULL,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expectedReturnAt" TIMESTAMPTZ(6),
    "returnedAt" TIMESTAMPTZ(6),
    "durationSeconds" INTEGER,
    "status" "BreakSessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "EmployeeBreakSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeAvailabilityEvent" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "eventType" "AvailabilityEventType" NOT NULL,
    "previousStatus" "AvailabilityStatus",
    "newStatus" "AvailabilityStatus" NOT NULL,
    "breakSessionId" UUID,
    "breakType" "BreakType",
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeAvailabilityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeAvailability_userId_key" ON "EmployeeAvailability"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeAvailability_activeBreakId_key" ON "EmployeeAvailability"("activeBreakId");

-- CreateIndex
CREATE INDEX "EmployeeAvailability_status_idx" ON "EmployeeAvailability"("status");

-- CreateIndex
CREATE INDEX "EmployeeAvailability_connectionStatus_idx" ON "EmployeeAvailability"("connectionStatus");

-- CreateIndex
CREATE INDEX "EmployeeBreakSession_userId_startedAt_idx" ON "EmployeeBreakSession"("userId", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "EmployeeBreakSession_userId_status_idx" ON "EmployeeBreakSession"("userId", "status");

-- CreateIndex
CREATE INDEX "EmployeeAvailabilityEvent_userId_createdAt_idx" ON "EmployeeAvailabilityEvent"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "User_organizationId_role_isActive_idx" ON "User"("organizationId", "role", "isActive");

-- Partial unique index: enforce at most one active break session per employee
CREATE UNIQUE INDEX "EmployeeBreakSession_one_active_per_user"
ON "EmployeeBreakSession"("userId")
WHERE "status" = 'ACTIVE';

-- Check constraints for break lifecycle integrity
ALTER TABLE "EmployeeBreakSession"
ADD CONSTRAINT "EmployeeBreakSession_expected_after_start"
CHECK ("expectedReturnAt" IS NULL OR "expectedReturnAt" >= "startedAt");

ALTER TABLE "EmployeeBreakSession"
ADD CONSTRAINT "EmployeeBreakSession_return_after_start"
CHECK ("returnedAt" IS NULL OR "returnedAt" >= "startedAt");

ALTER TABLE "EmployeeBreakSession"
ADD CONSTRAINT "EmployeeBreakSession_status_return_consistency"
CHECK (("status" = 'ACTIVE' AND "returnedAt" IS NULL) OR ("status" = 'COMPLETED' AND "returnedAt" IS NOT NULL));

ALTER TABLE "EmployeeAvailability"
ADD CONSTRAINT "EmployeeAvailability_break_consistency"
CHECK (("status" = 'ON_BREAK' AND "activeBreakId" IS NOT NULL) OR ("status" <> 'ON_BREAK' AND "activeBreakId" IS NULL));

-- AddForeignKey
ALTER TABLE "EmployeeAvailability" ADD CONSTRAINT "EmployeeAvailability_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAvailability" ADD CONSTRAINT "EmployeeAvailability_activeBreakId_fkey" FOREIGN KEY ("activeBreakId") REFERENCES "EmployeeBreakSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeBreakSession" ADD CONSTRAINT "EmployeeBreakSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAvailabilityEvent" ADD CONSTRAINT "EmployeeAvailabilityEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAvailabilityEvent" ADD CONSTRAINT "EmployeeAvailabilityEvent_breakSessionId_fkey" FOREIGN KEY ("breakSessionId") REFERENCES "EmployeeBreakSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;
