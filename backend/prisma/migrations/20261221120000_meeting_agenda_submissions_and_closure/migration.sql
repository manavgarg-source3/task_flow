-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'MEETING_SUBMISSION_OPENED';
ALTER TYPE "NotificationType" ADD VALUE 'MEETING_SUBMISSION_REMINDER';
ALTER TYPE "NotificationType" ADD VALUE 'MEETING_SUBMISSION_CLOSED';
ALTER TYPE "NotificationType" ADD VALUE 'MEETING_SUBMISSION_REOPENED';
ALTER TYPE "NotificationType" ADD VALUE 'MEETING_REPORT_READY';

-- AlterEnum
ALTER TYPE "MeetingStatus" ADD VALUE 'DRAFT';

-- CreateEnum
CREATE TYPE "MeetingSubmissionStatus" AS ENUM ('NOT_OPEN', 'OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "MeetingSubmissionType" AS ENUM ('AGENDA', 'SUGGESTION', 'DISCUSSION_POINT');

-- CreateEnum
CREATE TYPE "MeetingSubmissionReviewStatus" AS ENUM ('SUBMITTED', 'UNDER_REVIEW', 'SHORTLISTED', 'NOT_SELECTED');

-- CreateEnum
CREATE TYPE "MeetingAuditAction" AS ENUM (
  'MEETING_CREATED',
  'MEETING_UPDATED',
  'MEETING_PUBLISHED',
  'MEETING_CANCELLED',
  'MEETING_COMPLETED',
  'SUBMISSIONS_OPENED',
  'SUBMISSIONS_CLOSED_AUTO',
  'SUBMISSIONS_CLOSED_EARLY',
  'SUBMISSIONS_REOPENED',
  'SUBMISSION_CREATED',
  'SUBMISSION_UPDATED',
  'SUBMISSION_DELETED',
  'SUBMISSION_REVIEWED',
  'REPORT_GENERATED'
);

-- AlterTable
ALTER TABLE "Meeting"
  ADD COLUMN "objective" TEXT,
  ADD COLUMN "departmentId" UUID,
  ADD COLUMN "submissionOpensAt" TIMESTAMPTZ(6),
  ADD COLUMN "submissionClosesAt" TIMESTAMPTZ(6),
  ADD COLUMN "submissionStatus" "MeetingSubmissionStatus" NOT NULL DEFAULT 'NOT_OPEN',
  ADD COLUMN "publishedAt" TIMESTAMPTZ(6),
  ADD COLUMN "publishedById" UUID,
  ADD COLUMN "closedAt" TIMESTAMPTZ(6),
  ADD COLUMN "closedById" UUID,
  ADD COLUMN "closureReason" TEXT,
  ADD COLUMN "submissionReminderSentAt" TIMESTAMPTZ(6),
  ADD COLUMN "reportGeneratedAt" TIMESTAMPTZ(6),
  ADD COLUMN "closureNotificationSentAt" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "MeetingParticipant"
  ADD COLUMN "notifiedAt" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "MeetingSubmission" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    "meetingId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "submissionType" "MeetingSubmissionType" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT NOT NULL,
    "category" VARCHAR(80),
    "attachments" JSONB,
    "reviewStatus" "MeetingSubmissionReviewStatus" NOT NULL DEFAULT 'SUBMITTED',
    "reviewRemarks" TEXT,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMPTZ(6),
    "submittedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(6),
    "deletedById" UUID,
    "clientRequestId" VARCHAR(64),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "MeetingSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeetingSubmissionReviewHistory" (
    "id" UUID NOT NULL,
    "submissionId" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "reviewedById" UUID NOT NULL,
    "previousStatus" "MeetingSubmissionReviewStatus" NOT NULL,
    "newStatus" "MeetingSubmissionReviewStatus" NOT NULL,
    "remarks" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeetingSubmissionReviewHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeetingAuditEvent" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    "meetingId" UUID NOT NULL,
    "submissionId" UUID,
    "actorId" UUID,
    "action" "MeetingAuditAction" NOT NULL,
    "summary" VARCHAR(300) NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeetingAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Meeting_status_submissionStatus_submissionOpensAt_idx" ON "Meeting"("status", "submissionStatus", "submissionOpensAt");

-- CreateIndex
CREATE INDEX "Meeting_status_submissionStatus_submissionClosesAt_idx" ON "Meeting"("status", "submissionStatus", "submissionClosesAt");

-- CreateIndex
CREATE INDEX "Meeting_departmentId_idx" ON "Meeting"("departmentId");

-- CreateIndex
CREATE UNIQUE INDEX "MeetingSubmission_clientRequestId_key" ON "MeetingSubmission"("clientRequestId");

-- CreateIndex
CREATE INDEX "MeetingSubmission_meetingId_deletedAt_submittedAt_idx" ON "MeetingSubmission"("meetingId", "deletedAt", "submittedAt" DESC);

-- CreateIndex
CREATE INDEX "MeetingSubmission_meetingId_employeeId_deletedAt_idx" ON "MeetingSubmission"("meetingId", "employeeId", "deletedAt");

-- CreateIndex
CREATE INDEX "MeetingSubmission_meetingId_submissionType_reviewStatus_del_idx" ON "MeetingSubmission"("meetingId", "submissionType", "reviewStatus", "deletedAt");

-- CreateIndex
CREATE INDEX "MeetingSubmission_organizationId_employeeId_idx" ON "MeetingSubmission"("organizationId", "employeeId");

-- CreateIndex
CREATE INDEX "MeetingSubmissionReviewHistory_submissionId_createdAt_idx" ON "MeetingSubmissionReviewHistory"("submissionId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "MeetingSubmissionReviewHistory_meetingId_createdAt_idx" ON "MeetingSubmissionReviewHistory"("meetingId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "MeetingAuditEvent_meetingId_createdAt_idx" ON "MeetingAuditEvent"("meetingId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "MeetingAuditEvent_organizationId_createdAt_idx" ON "MeetingAuditEvent"("organizationId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingSubmission" ADD CONSTRAINT "MeetingSubmission_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingSubmission" ADD CONSTRAINT "MeetingSubmission_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingSubmission" ADD CONSTRAINT "MeetingSubmission_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingSubmission" ADD CONSTRAINT "MeetingSubmission_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingSubmissionReviewHistory" ADD CONSTRAINT "MeetingSubmissionReviewHistory_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "MeetingSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingSubmissionReviewHistory" ADD CONSTRAINT "MeetingSubmissionReviewHistory_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAuditEvent" ADD CONSTRAINT "MeetingAuditEvent_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAuditEvent" ADD CONSTRAINT "MeetingAuditEvent_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "MeetingSubmission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAuditEvent" ADD CONSTRAINT "MeetingAuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Data integrity checks
ALTER TABLE "Meeting"
  ADD CONSTRAINT "Meeting_submission_window_check"
  CHECK (
    "submissionOpensAt" IS NULL
    OR "submissionClosesAt" IS NULL
    OR "submissionClosesAt" > "submissionOpensAt"
  );
