-- AlterEnum
ALTER TYPE "MessageType" ADD VALUE 'SYSTEM_EVENT';

-- Update Message sender/type check constraint to allow SYSTEM_EVENT with null senderId
ALTER TABLE "Message" DROP CONSTRAINT "Message_sender_type_consistency";
ALTER TABLE "Message" ADD CONSTRAINT "Message_sender_type_consistency" CHECK (
  ("senderType"::text = 'USER' AND "senderId" IS NOT NULL AND "messageType"::text = 'TEXT')
  OR
  ("senderType"::text = 'SYSTEM' AND "senderId" IS NULL AND "messageType"::text = 'SYSTEM_EVENT')
);

-- CreateTable
CREATE TABLE "MessageReceipt" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "deliveredAt" TIMESTAMPTZ(6),
    "readAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "MessageReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatPresence" (
    "userId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "lastSeenAt" TIMESTAMPTZ(6),
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ChatPresence_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "MessageReceipt_messageId_recipientId_key" ON "MessageReceipt"("messageId", "recipientId");

-- CreateIndex
CREATE INDEX "MessageReceipt_recipientId_readAt_idx" ON "MessageReceipt"("recipientId", "readAt");

-- CreateIndex
CREATE INDEX "MessageReceipt_messageId_idx" ON "MessageReceipt"("messageId");

-- CreateIndex
CREATE INDEX "ChatPresence_organizationId_isOnline_idx" ON "ChatPresence"("organizationId", "isOnline");

-- AddForeignKey
ALTER TABLE "MessageReceipt" ADD CONSTRAINT "MessageReceipt_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageReceipt" ADD CONSTRAINT "MessageReceipt_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatPresence" ADD CONSTRAINT "ChatPresence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
