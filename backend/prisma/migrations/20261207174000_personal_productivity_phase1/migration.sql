-- CreateEnum
CREATE TYPE "PersonalTaskStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PersonalTaskPriority" AS ENUM ('URGENT', 'HIGH', 'NORMAL', 'LOW');

-- CreateEnum
CREATE TYPE "PersonalTaskActivityType" AS ENUM ('TASK_CREATED', 'TASK_UPDATED', 'TASK_STARTED', 'TASK_COMPLETED', 'TASK_REOPENED', 'TASK_CANCELLED', 'TASK_RESCHEDULED');

-- CreateTable
CREATE TABLE "PersonalTaskCategory" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "nameNormalized" VARCHAR(60) NOT NULL,
    "color" VARCHAR(20) NOT NULL DEFAULT '#75816B',
    "icon" VARCHAR(40) NOT NULL DEFAULT 'folder',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "PersonalTaskCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonalTask" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "categoryId" UUID,
    "title" VARCHAR(180) NOT NULL,
    "description" TEXT,
    "priority" "PersonalTaskPriority" NOT NULL DEFAULT 'NORMAL',
    "status" "PersonalTaskStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "startAt" TIMESTAMPTZ(6),
    "dueAt" TIMESTAMPTZ(6),
    "estimatedDurationMinutes" INTEGER,
    "completedAt" TIMESTAMPTZ(6),
    "cancelledAt" TIMESTAMPTZ(6),
    "clientRequestId" VARCHAR(64),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "PersonalTask_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PersonalTask_date_order_check" CHECK ("dueAt" IS NULL OR "startAt" IS NULL OR "dueAt" >= "startAt"),
    CONSTRAINT "PersonalTask_duration_positive_check" CHECK ("estimatedDurationMinutes" IS NULL OR "estimatedDurationMinutes" > 0)
);

-- CreateTable
CREATE TABLE "PersonalTaskActivity" (
    "id" UUID NOT NULL,
    "personalTaskId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "activityType" "PersonalTaskActivityType" NOT NULL,
    "previousValues" JSONB,
    "newValues" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonalTaskActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PersonalTaskCategory_ownerId_isDefault_idx" ON "PersonalTaskCategory"("ownerId", "isDefault");

-- CreateIndex
CREATE UNIQUE INDEX "PersonalTaskCategory_ownerId_nameNormalized_key" ON "PersonalTaskCategory"("ownerId", "nameNormalized");

-- CreateIndex
CREATE UNIQUE INDEX "PersonalTask_clientRequestId_key" ON "PersonalTask"("clientRequestId");

-- CreateIndex
CREATE INDEX "PersonalTask_ownerId_status_dueAt_idx" ON "PersonalTask"("ownerId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "PersonalTask_ownerId_categoryId_idx" ON "PersonalTask"("ownerId", "categoryId");

-- CreateIndex
CREATE INDEX "PersonalTask_ownerId_priority_idx" ON "PersonalTask"("ownerId", "priority");

-- CreateIndex
CREATE INDEX "PersonalTask_ownerId_createdAt_idx" ON "PersonalTask"("ownerId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "PersonalTaskActivity_personalTaskId_createdAt_idx" ON "PersonalTaskActivity"("personalTaskId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "PersonalTaskActivity_userId_createdAt_idx" ON "PersonalTaskActivity"("userId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "PersonalTaskCategory" ADD CONSTRAINT "PersonalTaskCategory_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalTask" ADD CONSTRAINT "PersonalTask_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalTask" ADD CONSTRAINT "PersonalTask_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "PersonalTaskCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalTaskActivity" ADD CONSTRAINT "PersonalTaskActivity_personalTaskId_fkey" FOREIGN KEY ("personalTaskId") REFERENCES "PersonalTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalTaskActivity" ADD CONSTRAINT "PersonalTaskActivity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
