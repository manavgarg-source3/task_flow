-- CreateEnum
CREATE TYPE "RecurrenceFrequency" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY', 'CUSTOM');

-- CreateEnum
CREATE TYPE "CustomRecurrenceUnit" AS ENUM ('DAYS', 'WEEKS', 'MONTHS');

-- CreateEnum
CREATE TYPE "MonthlyRecurrenceRule" AS ENUM ('CLAMP_TO_MONTH_END', 'SKIP_MISSING_DAY');

-- CreateEnum
CREATE TYPE "PersonalOccurrenceStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PersonalReminderOffsetType" AS ENUM ('AT_TIME', 'MINUTES_5', 'MINUTES_10', 'MINUTES_15', 'MINUTES_30', 'HOURS_1', 'DAYS_1', 'CUSTOM');

-- CreateEnum
CREATE TYPE "PersonalReminderStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'SNOOZED', 'DISMISSED', 'CANCELLED', 'FAILED', 'DEAD_LETTER');

-- AlterEnum
ALTER TYPE "PersonalTaskActivityType" ADD VALUE 'RECURRENCE_CREATED';
ALTER TYPE "PersonalTaskActivityType" ADD VALUE 'RECURRENCE_UPDATED';
ALTER TYPE "PersonalTaskActivityType" ADD VALUE 'RECURRENCE_PAUSED';
ALTER TYPE "PersonalTaskActivityType" ADD VALUE 'RECURRENCE_RESUMED';
ALTER TYPE "PersonalTaskActivityType" ADD VALUE 'RECURRENCE_STOPPED';
ALTER TYPE "PersonalTaskActivityType" ADD VALUE 'OCCURRENCE_COMPLETED';
ALTER TYPE "PersonalTaskActivityType" ADD VALUE 'OCCURRENCE_SKIPPED';
ALTER TYPE "PersonalTaskActivityType" ADD VALUE 'OCCURRENCE_RESCHEDULED';
ALTER TYPE "PersonalTaskActivityType" ADD VALUE 'REMINDER_SNOOZED';
ALTER TYPE "PersonalTaskActivityType" ADD VALUE 'REMINDER_DISMISSED';

-- CreateTable
CREATE TABLE "PersonalTaskRecurrence" (
    "id" UUID NOT NULL,
    "personalTaskId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "frequency" "RecurrenceFrequency" NOT NULL,
    "interval" INTEGER NOT NULL DEFAULT 1,
    "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "dayOfMonth" INTEGER,
    "monthlyRule" "MonthlyRecurrenceRule" NOT NULL DEFAULT 'CLAMP_TO_MONTH_END',
    "customUnit" "CustomRecurrenceUnit",
    "timeOfDayMinutes" INTEGER NOT NULL DEFAULT 540,
    "durationMinutes" INTEGER,
    "startDate" TIMESTAMPTZ(6) NOT NULL,
    "endDate" TIMESTAMPTZ(6),
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'UTC',
    "defaultReminderOffsets" JSONB,
    "horizonDays" INTEGER NOT NULL DEFAULT 30,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "pausedAt" TIMESTAMPTZ(6),
    "lastGeneratedAt" TIMESTAMPTZ(6),
    "nextOccurrenceAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "PersonalTaskRecurrence_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PersonalTaskRecurrence_interval_check" CHECK ("interval" >= 1 AND "interval" <= 365),
    CONSTRAINT "PersonalTaskRecurrence_dayOfMonth_check" CHECK ("dayOfMonth" IS NULL OR ("dayOfMonth" >= 1 AND "dayOfMonth" <= 31)),
    CONSTRAINT "PersonalTaskRecurrence_timeOfDayMinutes_check" CHECK ("timeOfDayMinutes" >= 0 AND "timeOfDayMinutes" <= 1439),
    CONSTRAINT "PersonalTaskRecurrence_durationMinutes_check" CHECK ("durationMinutes" IS NULL OR ("durationMinutes" >= 1 AND "durationMinutes" <= 1440)),
    CONSTRAINT "PersonalTaskRecurrence_horizonDays_check" CHECK ("horizonDays" >= 1 AND "horizonDays" <= 90),
    CONSTRAINT "PersonalTaskRecurrence_dateRange_check" CHECK ("endDate" IS NULL OR "endDate" >= "startDate")
);

-- CreateTable
CREATE TABLE "PersonalTaskOccurrence" (
    "id" UUID NOT NULL,
    "personalTaskId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "recurrenceId" UUID,
    "scheduledFor" TIMESTAMPTZ(6) NOT NULL,
    "dueAt" TIMESTAMPTZ(6),
    "status" "PersonalOccurrenceStatus" NOT NULL DEFAULT 'PENDING',
    "titleOverride" VARCHAR(180),
    "descriptionOverride" TEXT,
    "priorityOverride" "PersonalTaskPriority",
    "isCustomized" BOOLEAN NOT NULL DEFAULT false,
    "completedAt" TIMESTAMPTZ(6),
    "skippedAt" TIMESTAMPTZ(6),
    "cancelledAt" TIMESTAMPTZ(6),
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "PersonalTaskOccurrence_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PersonalTaskOccurrence_dueAt_check" CHECK ("dueAt" IS NULL OR "dueAt" >= "scheduledFor")
);

-- CreateTable
CREATE TABLE "PersonalTaskReminder" (
    "id" UUID NOT NULL,
    "occurrenceId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "offsetType" "PersonalReminderOffsetType" NOT NULL DEFAULT 'MINUTES_15',
    "offsetMinutes" INTEGER,
    "reminderAt" TIMESTAMPTZ(6) NOT NULL,
    "status" "PersonalReminderStatus" NOT NULL DEFAULT 'PENDING',
    "snoozedUntil" TIMESTAMPTZ(6),
    "localScheduledAt" TIMESTAMPTZ(6),
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "maxAttempts" SMALLINT NOT NULL DEFAULT 5,
    "nextRetryAt" TIMESTAMPTZ(6),
    "lastAttemptAt" TIMESTAMPTZ(6),
    "lastError" VARCHAR(500),
    "deliveredAt" TIMESTAMPTZ(6),
    "dismissedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "PersonalTaskReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PersonalTaskRecurrence_personalTaskId_key" ON "PersonalTaskRecurrence"("personalTaskId");

-- CreateIndex
CREATE INDEX "PersonalTaskRecurrence_isActive_nextOccurrenceAt_idx" ON "PersonalTaskRecurrence"("isActive", "nextOccurrenceAt");

-- CreateIndex
CREATE INDEX "PersonalTaskRecurrence_ownerId_isActive_idx" ON "PersonalTaskRecurrence"("ownerId", "isActive");

-- CreateIndex
CREATE INDEX "PersonalTaskOccurrence_ownerId_scheduledFor_idx" ON "PersonalTaskOccurrence"("ownerId", "scheduledFor");

-- CreateIndex
CREATE INDEX "PersonalTaskOccurrence_ownerId_status_scheduledFor_idx" ON "PersonalTaskOccurrence"("ownerId", "status", "scheduledFor");

-- CreateIndex
CREATE INDEX "PersonalTaskOccurrence_personalTaskId_scheduledFor_idx" ON "PersonalTaskOccurrence"("personalTaskId", "scheduledFor");

-- CreateIndex
CREATE UNIQUE INDEX "PersonalTaskOccurrence_recurrenceId_scheduledFor_key" ON "PersonalTaskOccurrence"("recurrenceId", "scheduledFor");

-- CreateIndex
CREATE INDEX "PersonalTaskReminder_status_reminderAt_idx" ON "PersonalTaskReminder"("status", "reminderAt");

-- CreateIndex
CREATE INDEX "PersonalTaskReminder_status_nextRetryAt_idx" ON "PersonalTaskReminder"("status", "nextRetryAt");

-- CreateIndex
CREATE INDEX "PersonalTaskReminder_ownerId_status_reminderAt_idx" ON "PersonalTaskReminder"("ownerId", "status", "reminderAt");

-- CreateIndex
CREATE INDEX "PersonalTaskReminder_occurrenceId_idx" ON "PersonalTaskReminder"("occurrenceId");

-- CreateIndex
CREATE UNIQUE INDEX "PersonalTaskReminder_occurrenceId_offsetType_reminderAt_key" ON "PersonalTaskReminder"("occurrenceId", "offsetType", "reminderAt");

-- AddForeignKey
ALTER TABLE "PersonalTaskRecurrence" ADD CONSTRAINT "PersonalTaskRecurrence_personalTaskId_fkey" FOREIGN KEY ("personalTaskId") REFERENCES "PersonalTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalTaskRecurrence" ADD CONSTRAINT "PersonalTaskRecurrence_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalTaskOccurrence" ADD CONSTRAINT "PersonalTaskOccurrence_personalTaskId_fkey" FOREIGN KEY ("personalTaskId") REFERENCES "PersonalTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalTaskOccurrence" ADD CONSTRAINT "PersonalTaskOccurrence_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalTaskOccurrence" ADD CONSTRAINT "PersonalTaskOccurrence_recurrenceId_fkey" FOREIGN KEY ("recurrenceId") REFERENCES "PersonalTaskRecurrence"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalTaskReminder" ADD CONSTRAINT "PersonalTaskReminder_occurrenceId_fkey" FOREIGN KEY ("occurrenceId") REFERENCES "PersonalTaskOccurrence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalTaskReminder" ADD CONSTRAINT "PersonalTaskReminder_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
