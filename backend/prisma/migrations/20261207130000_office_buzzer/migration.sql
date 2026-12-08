-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE 'BUZZER_SENT';
ALTER TYPE "ActivityType" ADD VALUE 'BUZZER_ACKNOWLEDGED';
ALTER TYPE "ActivityType" ADD VALUE 'BUZZER_CANCELLED';

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'BUZZER_CALL';

-- CreateEnum
CREATE TYPE "BuzzerStatus" AS ENUM ('PENDING', 'ACKNOWLEDGED', 'EXPIRED', 'CANCELLED', 'FAILED');

-- AlterTable
ALTER TABLE "NotificationPreference" ADD COLUMN     "buzzerEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "NotificationOutbox" ADD COLUMN     "buzzerCallId" UUID;

-- CreateTable
CREATE TABLE "BuzzerCall" (
    "id" UUID NOT NULL,
    "senderId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "message" VARCHAR(240),
    "status" "BuzzerStatus" NOT NULL DEFAULT 'PENDING',
    "clientRequestId" VARCHAR(64),
    "pushSentAt" TIMESTAMPTZ(6),
    "failureReason" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "acknowledgedAt" TIMESTAMPTZ(6),
    "cancelledAt" TIMESTAMPTZ(6),

    CONSTRAINT "BuzzerCall_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BuzzerCall_clientRequestId_key" ON "BuzzerCall"("clientRequestId");

-- CreateIndex
CREATE INDEX "BuzzerCall_senderId_createdAt_idx" ON "BuzzerCall"("senderId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "BuzzerCall_recipientId_status_createdAt_idx" ON "BuzzerCall"("recipientId", "status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "BuzzerCall_senderId_recipientId_createdAt_idx" ON "BuzzerCall"("senderId", "recipientId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "BuzzerCall_status_expiresAt_idx" ON "BuzzerCall"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "NotificationOutbox_buzzerCallId_idx" ON "NotificationOutbox"("buzzerCallId");

-- AddForeignKey
ALTER TABLE "BuzzerCall" ADD CONSTRAINT "BuzzerCall_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuzzerCall" ADD CONSTRAINT "BuzzerCall_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationOutbox" ADD CONSTRAINT "NotificationOutbox_buzzerCallId_fkey" FOREIGN KEY ("buzzerCallId") REFERENCES "BuzzerCall"("id") ON DELETE CASCADE ON UPDATE CASCADE;
