-- CreateEnum
CREATE TYPE "VoiceNoteUploadStatus" AS ENUM ('PENDING_UPLOAD', 'UPLOADING', 'UPLOADED', 'FAILED', 'DELETED');

-- CreateTable
CREATE TABLE "VoiceNote" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    "ownerId" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "storageKey" VARCHAR(255) NOT NULL,
    "originalFilename" VARCHAR(255),
    "mimeType" VARCHAR(80) NOT NULL DEFAULT 'audio/mp4',
    "fileSizeBytes" INTEGER,
    "checksumSha256" VARCHAR(64),
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "recordingStartedAt" TIMESTAMPTZ(6) NOT NULL,
    "recordingEndedAt" TIMESTAMPTZ(6),
    "uploadStatus" "VoiceNoteUploadStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "uploadError" TEXT,
    "clientRequestId" VARCHAR(64),
    "deletedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "VoiceNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VoiceNoteMarker" (
    "id" UUID NOT NULL,
    "voiceNoteId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "positionMs" INTEGER NOT NULL,
    "label" VARCHAR(160) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "VoiceNoteMarker_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VoiceNote_storageKey_key" ON "VoiceNote"("storageKey");

-- CreateIndex
CREATE UNIQUE INDEX "VoiceNote_clientRequestId_key" ON "VoiceNote"("clientRequestId");

-- CreateIndex
CREATE INDEX "VoiceNote_ownerId_deletedAt_createdAt_idx" ON "VoiceNote"("ownerId", "deletedAt", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "VoiceNote_ownerId_uploadStatus_idx" ON "VoiceNote"("ownerId", "uploadStatus");

-- CreateIndex
CREATE INDEX "VoiceNoteMarker_voiceNoteId_positionMs_idx" ON "VoiceNoteMarker"("voiceNoteId", "positionMs" ASC);

-- CreateIndex
CREATE INDEX "VoiceNoteMarker_ownerId_idx" ON "VoiceNoteMarker"("ownerId");

-- AddForeignKey
ALTER TABLE "VoiceNote" ADD CONSTRAINT "VoiceNote_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VoiceNoteMarker" ADD CONSTRAINT "VoiceNoteMarker_voiceNoteId_fkey" FOREIGN KEY ("voiceNoteId") REFERENCES "VoiceNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VoiceNoteMarker" ADD CONSTRAINT "VoiceNoteMarker_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Data integrity constraints
ALTER TABLE "VoiceNote"
  ADD CONSTRAINT "VoiceNote_durationMs_nonnegative_check"
  CHECK ("durationMs" >= 0);

ALTER TABLE "VoiceNote"
  ADD CONSTRAINT "VoiceNote_fileSize_positive_check"
  CHECK ("fileSizeBytes" IS NULL OR "fileSizeBytes" > 0);

ALTER TABLE "VoiceNote"
  ADD CONSTRAINT "VoiceNote_recording_window_check"
  CHECK ("recordingEndedAt" IS NULL OR "recordingEndedAt" >= "recordingStartedAt");

ALTER TABLE "VoiceNoteMarker"
  ADD CONSTRAINT "VoiceNoteMarker_positionMs_nonnegative_check"
  CHECK ("positionMs" >= 0);
