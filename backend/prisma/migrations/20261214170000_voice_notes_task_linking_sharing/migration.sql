-- Add Voice Note sharing notification type
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'VOICE_NOTE_SHARED';

-- Create Voice Note sharing and audit enums
CREATE TYPE "VoiceNoteSharingStatus" AS ENUM ('PRIVATE', 'SHARED', 'REVOKED');
CREATE TYPE "VoiceNoteAuditAction" AS ENUM ('LINKED', 'UNLINKED', 'CONTEXT_UPDATED', 'SHARED', 'REVOKED');

-- Create VoiceNoteTaskLink table
CREATE TABLE "VoiceNoteTaskLink" (
    "id" UUID NOT NULL,
    "voiceNoteId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "linkedById" UUID NOT NULL,
    "contextNote" VARCHAR(300),
    "sharingStatus" "VoiceNoteSharingStatus" NOT NULL DEFAULT 'PRIVATE',
    "linkedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sharedAt" TIMESTAMPTZ(6),
    "unlinkedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "VoiceNoteTaskLink_pkey" PRIMARY KEY ("id")
);

-- Create VoiceNoteAuditEvent table
CREATE TABLE "VoiceNoteAuditEvent" (
    "id" UUID NOT NULL,
    "voiceNoteId" UUID NOT NULL,
    "taskId" UUID,
    "actorId" UUID NOT NULL,
    "action" "VoiceNoteAuditAction" NOT NULL,
    "previousStatus" "VoiceNoteSharingStatus",
    "nextStatus" "VoiceNoteSharingStatus",
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VoiceNoteAuditEvent_pkey" PRIMARY KEY ("id")
);

-- Indexes & Partial Unique Index (prevents duplicate active links while preserving unlinked history)
CREATE INDEX "VoiceNoteTaskLink_voiceNoteId_unlinkedAt_idx" ON "VoiceNoteTaskLink"("voiceNoteId", "unlinkedAt");
CREATE INDEX "VoiceNoteTaskLink_taskId_unlinkedAt_sharingStatus_idx" ON "VoiceNoteTaskLink"("taskId", "unlinkedAt", "sharingStatus");
CREATE INDEX "VoiceNoteTaskLink_linkedById_idx" ON "VoiceNoteTaskLink"("linkedById");
CREATE UNIQUE INDEX "VoiceNoteTaskLink_active_unique" ON "VoiceNoteTaskLink"("voiceNoteId", "taskId") WHERE "unlinkedAt" IS NULL;

CREATE INDEX "VoiceNoteAuditEvent_voiceNoteId_createdAt_idx" ON "VoiceNoteAuditEvent"("voiceNoteId", "createdAt" DESC);
CREATE INDEX "VoiceNoteAuditEvent_taskId_createdAt_idx" ON "VoiceNoteAuditEvent"("taskId", "createdAt" DESC);

-- Foreign Keys
ALTER TABLE "VoiceNoteTaskLink" ADD CONSTRAINT "VoiceNoteTaskLink_voiceNoteId_fkey" FOREIGN KEY ("voiceNoteId") REFERENCES "VoiceNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VoiceNoteTaskLink" ADD CONSTRAINT "VoiceNoteTaskLink_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VoiceNoteTaskLink" ADD CONSTRAINT "VoiceNoteTaskLink_linkedById_fkey" FOREIGN KEY ("linkedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "VoiceNoteAuditEvent" ADD CONSTRAINT "VoiceNoteAuditEvent_voiceNoteId_fkey" FOREIGN KEY ("voiceNoteId") REFERENCES "VoiceNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VoiceNoteAuditEvent" ADD CONSTRAINT "VoiceNoteAuditEvent_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VoiceNoteAuditEvent" ADD CONSTRAINT "VoiceNoteAuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
