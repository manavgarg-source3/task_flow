export type ModelTransferClassification =
  | 'INCLUDED'
  | 'EXCLUDED_SECURITY'
  | 'EXCLUDED_TEMPORARY'
  | 'EXCLUDED_RUNTIME'
  | 'EXCLUDED_EXTERNAL_STORAGE'
  | 'MANUAL_REVIEW_REQUIRED';

export interface ModelClassificationRule {
  classification: ModelTransferClassification;
  reason: string;
  csvFilename?: string;
  /**
   * Optional list of nullable FK fields whose referenced model is excluded;
   * those fields are nulled during export/import to prevent orphan FK errors.
   */
  nullifyForeignKeys?: string[];
  /**
   * Explicit allowlist of non-sensitive fields allowed under `--conflict-policy update`.
   * Password hashes, tokens, runtime session pointers, and immutable IDs are never allowed.
   */
  mutableUpdateAllowlist?: string[];
  /**
   * Marks records that also reference external binary storage objects (metadata-only CSV).
   */
  hasExternalStorageReference?: boolean;
}

export function toSnakeCaseFilename(modelName: string): string {
  const snake = modelName
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
  return `${snake}.csv`;
}

export const TRANSFER_MODEL_MANIFEST: Record<string, ModelClassificationRule> = {
  User: {
    classification: 'INCLUDED',
    reason: 'Core Admin and Employee identities referenced by organization tasks, teams, chat, and personal productivity.',
    // Intentionally excludes passwordHash, role escalation, and deleted/security credentials from update allowlist
    mutableUpdateAllowlist: ['fullName', 'phone', 'jobTitle', 'isActive'],
  },
  NotificationPreference: {
    classification: 'INCLUDED',
    reason: 'Durable per-user notification and chat alert preferences.',
    mutableUpdateAllowlist: [
      'pushEnabled',
      'emailEnabled',
      'deadlineReminders',
      'buzzerEnabled',
      'chatDirectPushEnabled',
      'chatTaskPushEnabled',
      'chatMuteActiveConversation',
    ],
  },
  Team: {
    classification: 'INCLUDED',
    reason: 'Core CAD organizational team structure and Team Lead references.',
    mutableUpdateAllowlist: ['name', 'normalizedName', 'description', 'status', 'leadEmployeeId'],
  },
  TeamMembership: {
    classification: 'INCLUDED',
    reason: 'Active and historical employee-to-team membership stints.',
    mutableUpdateAllowlist: ['isPrimary', 'isActive', 'removedAt', 'removedById'],
  },
  TeamMembershipEvent: {
    classification: 'INCLUDED',
    reason: 'Immutable chronological audit trail for team membership changes.',
  },
  TaskAssignmentGroup: {
    classification: 'INCLUDED',
    reason: 'Batch assignment definitions preserving team/multi-employee task execution modes.',
    mutableUpdateAllowlist: ['title', 'description', 'cancelledAt', 'cancellationReason'],
  },
  TeamMembershipSnapshot: {
    classification: 'INCLUDED',
    reason: 'Immutable assignment-time membership snapshots preserved independently of future team changes.',
  },
  Task: {
    classification: 'INCLUDED',
    reason: 'Core organization-assigned work items, deadlines, and lifecycle status.',
    mutableUpdateAllowlist: [
      'title',
      'description',
      'instructions',
      'status',
      'priority',
      'progressPercent',
    ],
  },
  TaskAssignment: {
    classification: 'INCLUDED',
    reason: 'Per-employee task participant roles (LEAD/MEMBER) and execution progress.',
    mutableUpdateAllowlist: ['assignmentRole', 'status', 'progressPercent', 'isActive'],
  },
  TaskSubmission: {
    classification: 'INCLUDED',
    reason: 'Immutable versioned task submission records and Admin review decisions.',
  },
  TaskLink: {
    classification: 'INCLUDED',
    reason: 'Reference URLs and submission deliverable URLs attached to tasks.',
  },
  TaskActivity: {
    classification: 'INCLUDED',
    reason: 'Organization task audit timeline events.',
  },
  Notification: {
    classification: 'INCLUDED',
    reason: 'Durable user-facing in-app notification history.',
    mutableUpdateAllowlist: ['isRead', 'readAt'],
  },
  MonthlyReportDelivery: {
    classification: 'INCLUDED',
    reason: 'Durable monthly report generation and delivery audit history.',
  },
  PersonalTaskCategory: {
    classification: 'INCLUDED',
    reason: 'Owner-private personal productivity categories.',
    mutableUpdateAllowlist: ['name', 'nameNormalized', 'colorHex'],
  },
  PersonalTask: {
    classification: 'INCLUDED',
    reason: 'Owner-private personal productivity tasks and statuses.',
    mutableUpdateAllowlist: ['title', 'description', 'priority', 'status'],
  },
  PersonalTaskRecurrence: {
    classification: 'INCLUDED',
    reason: 'User-configured recurrence rules for personal productivity tasks.',
  },
  PersonalTaskOccurrence: {
    classification: 'INCLUDED',
    reason: 'Materialized recurring personal task occurrences and schedules.',
  },
  PersonalTaskReminder: {
    classification: 'INCLUDED',
    reason: 'User-configured reminder schedules on personal task occurrences.',
  },
  PersonalTaskActivity: {
    classification: 'INCLUDED',
    reason: 'Owner-private audit timeline for personal tasks.',
  },
  EmployeeBreakSession: {
    classification: 'INCLUDED',
    reason: 'Durable historical employee break records.',
  },
  EmployeeAvailabilityEvent: {
    classification: 'INCLUDED',
    reason: 'Durable employee availability history; runtime presenceSessionId is sanitized to null because EmployeePresenceSession is excluded.',
    nullifyForeignKeys: ['presenceSessionId'],
  },
  Conversation: {
    classification: 'INCLUDED',
    reason: 'Canonical Direct and Task-linked chat conversations.',
    mutableUpdateAllowlist: ['lastMessageAt', 'archivedAt'],
  },
  ConversationParticipant: {
    classification: 'INCLUDED',
    reason: 'Authorized conversation participants and read cursors.',
    mutableUpdateAllowlist: ['lastReadAt', 'isActive'],
  },
  Message: {
    classification: 'INCLUDED',
    reason: 'Persisted user and system chat messages including self-referenced replies.',
    mutableUpdateAllowlist: ['content', 'editedAt', 'deletedAt', 'deletedById'],
  },
  MessageReaction: {
    classification: 'INCLUDED',
    reason: 'Message emoji reactions.',
  },
  MessageReceipt: {
    classification: 'INCLUDED',
    reason: 'Per-message delivery and read receipt timestamps.',
  },
  MessageEditHistory: {
    classification: 'INCLUDED',
    reason: 'Audit history of edited chat message revisions.',
  },
  Meeting: {
    classification: 'INCLUDED',
    reason: 'Draft, scheduled, completed, and cancelled CAD organization meetings with agenda submission windows.',
    mutableUpdateAllowlist: ['title', 'description', 'objective', 'location', 'externalUrl', 'status', 'submissionStatus'],
  },
  MeetingParticipant: {
    classification: 'INCLUDED',
    reason: 'Invited employee participants on meetings.',
  },
  MeetingSubmission: {
    classification: 'INCLUDED',
    reason: 'Employee agenda, suggestion, and discussion point submissions for meetings.',
    mutableUpdateAllowlist: ['title', 'description', 'category', 'reviewStatus', 'reviewRemarks'],
  },
  MeetingSubmissionReviewHistory: {
    classification: 'INCLUDED',
    reason: 'Immutable admin review status transition history for meeting submissions.',
  },
  MeetingAuditEvent: {
    classification: 'INCLUDED',
    reason: 'Immutable lifecycle and submission audit trail for meetings.',
  },
  VoiceNote: {
    classification: 'INCLUDED',
    reason: 'Private Voice Note metadata only; audio binaries reside in external storage and are tracked in storage-manifest.json.',
    hasExternalStorageReference: true,
    mutableUpdateAllowlist: ['title'],
  },
  VoiceNoteMarker: {
    classification: 'INCLUDED',
    reason: 'Timestamp markers belonging to Voice Notes.',
    mutableUpdateAllowlist: ['label', 'positionMs'],
  },
  VoiceNoteTaskLink: {
    classification: 'INCLUDED',
    reason: 'Voice Note-to-Task relationships preserving default PRIVATE vs explicit SHARED status.',
    mutableUpdateAllowlist: ['contextNote', 'sharingStatus', 'sharedAt', 'unlinkedAt'],
  },
  VoiceNoteAuditEvent: {
    classification: 'INCLUDED',
    reason: 'Privacy audit ledger for Voice Note task linking and sharing transitions.',
  },

  // Security & Credentials
  RefreshToken: {
    classification: 'EXCLUDED_SECURITY',
    reason: 'Contains rotating refresh token hashes and active dev login session bindings.',
  },
  DeviceToken: {
    classification: 'EXCLUDED_SECURITY',
    reason: 'Contains FCM/APNs push device registration tokens bound to dev builds.',
  },
  PasswordResetToken: {
    classification: 'EXCLUDED_SECURITY',
    reason: 'Contains hashed password reset tokens/OTP challenges.',
  },
  EmployeeInvitationToken: {
    classification: 'EXCLUDED_SECURITY',
    reason: 'Contains temporary employee onboarding invitation token hashes.',
  },

  // Runtime & Presence State
  EmployeePresenceSession: {
    classification: 'EXCLUDED_RUNTIME',
    reason: 'Runtime dev websocket/heartbeat presence sessions.',
  },
  EmployeeAvailability: {
    classification: 'EXCLUDED_RUNTIME',
    reason: 'Mutable live runtime employee availability and active session pointers.',
  },
  ChatPresence: {
    classification: 'EXCLUDED_RUNTIME',
    reason: 'Runtime Socket.IO chat online status and typing presence pings.',
  },

  // Temporary Worker Queues & Retry State
  NotificationOutbox: {
    classification: 'EXCLUDED_TEMPORARY',
    reason: 'Transient transactional worker outbox queue with retry/dead-letter state.',
  },
  MeetingReminder: {
    classification: 'EXCLUDED_TEMPORARY',
    reason: 'Worker-scheduled reminder dispatch queue with lock/attempt metadata.',
  },

  // Manual Review Required
  BuzzerCall: {
    classification: 'MANUAL_REVIEW_REQUIRED',
    reason: '120s-TTL real-time cabin buzzer alerts; usually dev test artifacts requiring explicit operator review before migration.',
  },
};

export interface ClassificationAuditResult {
  includedModels: string[];
  excludedModels: Array<{ model: string; rule: ModelClassificationRule }>;
  manualReviewModels: Array<{ model: string; rule: ModelClassificationRule }>;
  unclassifiedModels: string[];
}

export function evaluateManifestCoverage(
  schemaModelNames: string[],
  manifest: Record<string, ModelClassificationRule> = TRANSFER_MODEL_MANIFEST,
): ClassificationAuditResult {
  const includedModels: string[] = [];
  const excludedModels: Array<{ model: string; rule: ModelClassificationRule }> = [];
  const manualReviewModels: Array<{ model: string; rule: ModelClassificationRule }> = [];
  const unclassifiedModels: string[] = [];

  for (const modelName of schemaModelNames) {
    const rule = manifest[modelName];
    if (!rule) {
      unclassifiedModels.push(modelName);
      continue;
    }
    if (rule.classification === 'INCLUDED') {
      includedModels.push(modelName);
    } else if (rule.classification === 'MANUAL_REVIEW_REQUIRED') {
      manualReviewModels.push({ model: modelName, rule });
    } else {
      excludedModels.push({ model: modelName, rule });
    }
  }

  return {
    includedModels,
    excludedModels,
    manualReviewModels,
    unclassifiedModels,
  };
}

export function assertAllModelsClassified(
  schemaModelNames: string[],
  manifest: Record<string, ModelClassificationRule> = TRANSFER_MODEL_MANIFEST,
): ClassificationAuditResult {
  const result = evaluateManifestCoverage(schemaModelNames, manifest);
  if (result.unclassifiedModels.length > 0) {
    throw new Error(
      `Unclassified Prisma models found in schema: ${result.unclassifiedModels.join(
        ', ',
      )}. Update transfer-manifest.ts before exporting.`,
    );
  }
  return result;
}

export function resolveCsvFilename(
  modelName: string,
  tableName: string,
  manifest: Record<string, ModelClassificationRule> = TRANSFER_MODEL_MANIFEST,
): string {
  const custom = manifest[modelName]?.csvFilename;
  return custom ?? toSnakeCaseFilename(tableName);
}
