import { AppEnv, parseEnv } from '../../src/config/env';
import { prisma } from '../../src/database/prisma';

export const TEST_DATABASE_URL =
  'postgresql://taskflow:taskflow_dev_pwd@localhost:5433/taskflow_test?schema=public';

export function getTestEnv(): AppEnv {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.NODE_ENV = 'test';
  return parseEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    DATABASE_URL: TEST_DATABASE_URL,
    API_PREFIX: '/api/v1',
    LOG_LEVEL: 'silent',
    CORS_ORIGINS: 'https://staging.taskflow.app',
    JWT_ACCESS_SECRET: 'test-only-taskflow-access-secret-min-32-chars',
    JWT_ISSUER: 'taskflow-api',
    JWT_AUDIENCE: 'taskflow-mobile',
    ACCESS_TOKEN_TTL: '15m',
    REFRESH_TOKEN_TTL_DAYS: '30',
  });
}

export async function resetTestDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "RefreshToken", "DeviceToken", "PasswordResetToken", "NotificationPreference", "Notification", "NotificationOutbox", "MonthlyReportDelivery", "BuzzerCall", "VoiceNoteAuditEvent", "VoiceNoteTaskLink", "VoiceNoteMarker", "VoiceNote", "MeetingAuditEvent", "MeetingSubmissionReviewHistory", "MeetingSubmission", "MeetingReminder", "MeetingParticipant", "Meeting", "MessageReaction", "MessageReceipt", "MessageEditHistory", "Message", "ConversationParticipant", "Conversation", "ChatPresence", "EmployeeAvailabilityEvent", "EmployeeAvailability", "EmployeePresenceSession", "EmployeeBreakSession", "PersonalTaskReminder", "PersonalTaskOccurrence", "PersonalTaskRecurrence", "PersonalTaskActivity", "PersonalTask", "PersonalTaskCategory", "TeamMembershipSnapshot", "TaskActivity", "TaskLink", "TaskSubmission", "TaskAssignment", "Task", "TaskAssignmentGroup", "TeamMembershipEvent", "TeamMembership", "Team", "User" RESTART IDENTITY CASCADE;',
  );
}
