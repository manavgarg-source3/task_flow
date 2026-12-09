-- Enable pg_trgm for partial message text search indexing
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Extend NotificationType enum
ALTER TYPE "NotificationType" ADD VALUE 'CHAT_DIRECT_MESSAGE';
ALTER TYPE "NotificationType" ADD VALUE 'CHAT_TASK_MESSAGE';
ALTER TYPE "NotificationType" ADD VALUE 'CHAT_MESSAGE_REPLY';

-- AlterTable: NotificationPreference
ALTER TABLE "NotificationPreference"
  ADD COLUMN "chatDirectPushEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "chatTaskPushEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "chatMuteActiveConversation" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable: NotificationOutbox
ALTER TABLE "NotificationOutbox"
  ADD COLUMN "conversationId" UUID,
  ADD COLUMN "messageId" UUID;

-- AlterTable: Message
ALTER TABLE "Message"
  ADD COLUMN "deletedById" UUID;

-- CreateTable: MessageReaction
CREATE TABLE "MessageReaction" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "emoji" VARCHAR(16) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "MessageReaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NotificationOutbox_conversationId_idx" ON "NotificationOutbox"("conversationId");
CREATE INDEX "NotificationOutbox_messageId_idx" ON "NotificationOutbox"("messageId");
CREATE INDEX "Message_replyToMessageId_idx" ON "Message"("replyToMessageId");
CREATE INDEX "Message_content_trgm_idx" ON "Message" USING GIN ("content" gin_trgm_ops) WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX "MessageReaction_messageId_userId_emoji_key" ON "MessageReaction"("messageId", "userId", "emoji");
CREATE INDEX "MessageReaction_messageId_idx" ON "MessageReaction"("messageId");
CREATE INDEX "MessageReaction_userId_idx" ON "MessageReaction"("userId");

-- AddForeignKey
ALTER TABLE "NotificationOutbox" ADD CONSTRAINT "NotificationOutbox_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "NotificationOutbox" ADD CONSTRAINT "NotificationOutbox_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Message" ADD CONSTRAINT "Message_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MessageReaction" ADD CONSTRAINT "MessageReaction_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MessageReaction" ADD CONSTRAINT "MessageReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
