-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'MEETING_SCHEDULED';
ALTER TYPE "NotificationType" ADD VALUE 'MEETING_RESCHEDULED';
ALTER TYPE "NotificationType" ADD VALUE 'MEETING_CANCELLED';
ALTER TYPE "NotificationType" ADD VALUE 'MEETING_REMINDER';
ALTER TYPE "NotificationType" ADD VALUE 'MEETING_INVITATION_UPDATED';
ALTER TYPE "NotificationType" ADD VALUE 'MEETING_PARTICIPANT_REMOVED';

-- CreateEnum
CREATE TYPE "MeetingReminderType" AS ENUM ('REMINDER_24H', 'REMINDER_30M', 'REMINDER_IMMEDIATE', 'CUSTOM');

-- CreateEnum
CREATE TYPE "MeetingReminderStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'CANCELLED', 'FAILED', 'DEAD_LETTER');

-- AlterTable
ALTER TABLE "Meeting" ADD COLUMN     "clientRequestId" VARCHAR(64),
ADD COLUMN     "scheduleVersion" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "meetingId" UUID;

-- AlterTable
ALTER TABLE "NotificationOutbox" ADD COLUMN     "meetingId" UUID;

-- CreateTable
CREATE TABLE "MeetingReminder" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    "meetingId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "scheduleVersion" INTEGER NOT NULL DEFAULT 1,
    "reminderType" "MeetingReminderType" NOT NULL,
    "offsetMinutes" INTEGER NOT NULL,
    "reminderAt" TIMESTAMPTZ(6) NOT NULL,
    "status" "MeetingReminderStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "maxAttempts" SMALLINT NOT NULL DEFAULT 5,
    "nextRetryAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttemptAt" TIMESTAMPTZ(6),
    "deliveredAt" TIMESTAMPTZ(6),
    "cancelledAt" TIMESTAMPTZ(6),
    "lastError" TEXT,
    "idempotencyKey" VARCHAR(160) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "MeetingReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Meeting_clientRequestId_key" ON "Meeting"("clientRequestId");

-- CreateIndex
CREATE INDEX "Notification_meetingId_idx" ON "Notification"("meetingId");

-- CreateIndex
CREATE INDEX "NotificationOutbox_meetingId_idx" ON "NotificationOutbox"("meetingId");

-- CreateIndex
CREATE UNIQUE INDEX "MeetingReminder_idempotencyKey_key" ON "MeetingReminder"("idempotencyKey");

-- CreateIndex
CREATE INDEX "MeetingReminder_status_reminderAt_idx" ON "MeetingReminder"("status", "reminderAt");

-- CreateIndex
CREATE INDEX "MeetingReminder_status_nextRetryAt_idx" ON "MeetingReminder"("status", "nextRetryAt");

-- CreateIndex
CREATE INDEX "MeetingReminder_meetingId_status_idx" ON "MeetingReminder"("meetingId", "status");

-- CreateIndex
CREATE INDEX "MeetingReminder_recipientId_status_idx" ON "MeetingReminder"("recipientId", "status");

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationOutbox" ADD CONSTRAINT "NotificationOutbox_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingReminder" ADD CONSTRAINT "MeetingReminder_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingReminder" ADD CONSTRAINT "MeetingReminder_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
