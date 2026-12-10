-- AlterEnum
ALTER TYPE "ConnectionPresenceStatus" ADD VALUE IF NOT EXISTS 'CONNECTION_LOST';

-- AlterEnum
ALTER TYPE "AvailabilityEventType" ADD VALUE IF NOT EXISTS 'WENT_ONLINE';
ALTER TYPE "AvailabilityEventType" ADD VALUE IF NOT EXISTS 'WENT_OFFLINE';
ALTER TYPE "AvailabilityEventType" ADD VALUE IF NOT EXISTS 'CONNECTION_LOST';
ALTER TYPE "AvailabilityEventType" ADD VALUE IF NOT EXISTS 'SESSION_EXPIRED';

-- CreateEnum
CREATE TYPE "PresenceSessionStatus" AS ENUM ('ONLINE', 'CONNECTION_LOST', 'ENDED');

-- CreateEnum
CREATE TYPE "PresenceEndReason" AS ENUM ('EXPLICIT_OFFLINE', 'STALE_EXPIRED', 'ACCOUNT_DEACTIVATED', 'ADMIN_REVOKED');

-- CreateTable
CREATE TABLE "EmployeePresenceSession" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMPTZ(6),
    "lastHeartbeatAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "PresenceSessionStatus" NOT NULL DEFAULT 'ONLINE',
    "endReason" "PresenceEndReason",
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "EmployeePresenceSession_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "EmployeeAvailability" ADD COLUMN "activePresenceSessionId" UUID;

-- AlterTable
ALTER TABLE "EmployeeAvailabilityEvent" ADD COLUMN "presenceSessionId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeAvailability_activePresenceSessionId_key" ON "EmployeeAvailability"("activePresenceSessionId");

-- CreateIndex
CREATE INDEX "EmployeePresenceSession_employeeId_startedAt_idx" ON "EmployeePresenceSession"("employeeId", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "EmployeePresenceSession_status_lastHeartbeatAt_idx" ON "EmployeePresenceSession"("status", "lastHeartbeatAt");

-- Partial unique index: strictly one active presence session per employee
CREATE UNIQUE INDEX "EmployeePresenceSession_one_active_per_employee"
ON "EmployeePresenceSession"("employeeId")
WHERE "status" IN ('ONLINE', 'CONNECTION_LOST');

-- Consistency check: ENDED requires endedAt; active states require endedAt IS NULL
ALTER TABLE "EmployeePresenceSession"
ADD CONSTRAINT "EmployeePresenceSession_state_consistency"
CHECK (
  ("status" = 'ENDED' AND "endedAt" IS NOT NULL)
  OR ("status" IN ('ONLINE', 'CONNECTION_LOST') AND "endedAt" IS NULL)
);

-- AddForeignKey
ALTER TABLE "EmployeePresenceSession" ADD CONSTRAINT "EmployeePresenceSession_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAvailability" ADD CONSTRAINT "EmployeeAvailability_activePresenceSessionId_fkey" FOREIGN KEY ("activePresenceSessionId") REFERENCES "EmployeePresenceSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAvailabilityEvent" ADD CONSTRAINT "EmployeeAvailabilityEvent_presenceSessionId_fkey" FOREIGN KEY ("presenceSessionId") REFERENCES "EmployeePresenceSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;
