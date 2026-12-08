-- CreateEnum
CREATE TYPE "MonthlyReportType" AS ENUM ('EMPLOYEE_MONTHLY', 'ADMIN_ORG_MONTHLY');

-- CreateEnum
CREATE TYPE "MonthlyReportStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'DEAD_LETTER');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'PERSONAL_MONTHLY_REPORT';
ALTER TYPE "NotificationType" ADD VALUE 'ORGANIZATION_MONTHLY_REPORT';

-- AlterTable
ALTER TABLE "NotificationOutbox" ADD COLUMN "monthlyReportDeliveryId" UUID;

-- CreateTable
CREATE TABLE "MonthlyReportDelivery" (
    "id" UUID NOT NULL,
    "recipientUserId" UUID NOT NULL,
    "reportType" "MonthlyReportType" NOT NULL,
    "reportingPeriodStart" TIMESTAMPTZ(6) NOT NULL,
    "reportingPeriodEnd" TIMESTAMPTZ(6) NOT NULL,
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'UTC',
    "status" "MonthlyReportStatus" NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "lastError" VARCHAR(500),
    "generatedAt" TIMESTAMPTZ(6),
    "sentAt" TIMESTAMPTZ(6),
    "failedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "MonthlyReportDelivery_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MonthlyReportDelivery_period_check" CHECK ("reportingPeriodEnd" >= "reportingPeriodStart")
);

-- CreateIndex
CREATE UNIQUE INDEX "MonthlyReportDelivery_idempotencyKey_key" ON "MonthlyReportDelivery"("idempotencyKey");

-- CreateIndex
CREATE INDEX "MonthlyReportDelivery_status_createdAt_idx" ON "MonthlyReportDelivery"("status", "createdAt");

-- CreateIndex
CREATE INDEX "MonthlyReportDelivery_recipientUserId_reportingPeriodStart_idx" ON "MonthlyReportDelivery"("recipientUserId", "reportingPeriodStart");

-- CreateIndex
CREATE UNIQUE INDEX "MonthlyReportDelivery_reportType_recipientUserId_reportingP_key" ON "MonthlyReportDelivery"("reportType", "recipientUserId", "reportingPeriodStart");

-- CreateIndex
CREATE INDEX "NotificationOutbox_monthlyReportDeliveryId_idx" ON "NotificationOutbox"("monthlyReportDeliveryId");

-- AddForeignKey
ALTER TABLE "NotificationOutbox" ADD CONSTRAINT "NotificationOutbox_monthlyReportDeliveryId_fkey" FOREIGN KEY ("monthlyReportDeliveryId") REFERENCES "MonthlyReportDelivery"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyReportDelivery" ADD CONSTRAINT "MonthlyReportDelivery_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
