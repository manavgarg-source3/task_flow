import dotenv from 'dotenv';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'staging', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .refine(
      val => val.startsWith('postgresql://') || val.startsWith('postgres://'),
      'DATABASE_URL must be a valid PostgreSQL connection string',
    ),
  API_PREFIX: z
    .string()
    .min(1)
    .default('/api/v1')
    .refine(val => val.startsWith('/'), 'API_PREFIX must start with /'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  CORS_ORIGINS: z.string().default(''),
  ALLOW_LOCALHOST_HTTP_LINKS: z
    .enum(['true', 'false'])
    .default('false')
    .transform(val => val === 'true'),

  // Auth & Tokens
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ISSUER: z.string().min(1).default('taskflow-api'),
  JWT_AUDIENCE: z.string().min(1).default('taskflow-mobile'),
  ACCESS_TOKEN_TTL: z.string().min(1).default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),

  // Organization & Worker Scheduling
  ORG_TIMEZONE: z.string().min(1).default('Asia/Kolkata'),
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(500).default(5000),
  DEADLINE_CRON_INTERVAL_MS: z.coerce.number().int().min(10000).default(900000),
  DEADLINE_REMINDER_HOURS: z.coerce.number().int().min(1).max(168).default(24),

  // Personal Productivity Recurrence & Reminder Worker Scheduling
  PERSONAL_RECURRENCE_CRON_INTERVAL_MS: z.coerce.number().int().min(1000).default(60000),
  PERSONAL_REMINDER_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).default(15000),
  PERSONAL_RECURRENCE_HORIZON_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  PERSONAL_REMINDER_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),

  // Meetings Management Reminder & Submission Window Worker Scheduling
  MEETING_REMINDER_OFFSETS_MINUTES: z.string().trim().min(1).default('1440,30'),
  MEETING_REMINDER_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).default(15000),
  MEETING_REMINDER_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  MEETING_SUBMISSION_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).default(15000),
  MEETING_SUBMISSION_REMINDER_MINUTES: z.coerce.number().int().min(5).max(10080).default(120),

  // Monthly Productivity Report Scheduling
  MONTHLY_REPORT_CRON_INTERVAL_MS: z.coerce.number().int().min(5000).default(3600000),
  MONTHLY_REPORT_SEND_DAY: z.coerce.number().int().min(1).max(28).default(1),
  MONTHLY_REPORT_SEND_HOUR_UTC: z.coerce.number().int().min(0).max(23).default(8),

  // Office Buzzer Configuration
  BUZZER_EXPIRY_SECONDS: z.coerce.number().int().min(30).max(900).default(120),
  BUZZER_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(20).default(3),
  BUZZER_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(60).max(3600).default(300),

  // Real-Time Connection Presence Configuration
  PRESENCE_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(5000).max(120000).default(30000),
  PRESENCE_HEARTBEAT_TIMEOUT_MS: z.coerce.number().int().min(10000).max(600000).default(90000),
  PRESENCE_STALE_THRESHOLD_MS: z.coerce.number().int().min(15000).max(600000).default(90000),
  PRESENCE_EXPIRY_TIMEOUT_MS: z.coerce.number().int().min(30000).max(3600000).default(300000),
  PRESENCE_SWEEP_INTERVAL_MS: z.coerce.number().int().min(5000).max(120000).default(15000),

  // Push Notifications (FCM)
  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_CLIENT_EMAIL: z.string().optional(),
  FIREBASE_PRIVATE_KEY: z.string().optional(),

  // Email Delivery (Resend primary + optional SMTP)
  EMAIL_PROVIDER: z.enum(['resend', 'smtp']).default('resend'),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM_ADDRESS: z.string().default('TaskFlow <noreply@mail.taskflow.app>'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform(val => val === 'true'),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FALLBACK_HOST: z.string().optional(),
  SMTP_FALLBACK_PORT: z.coerce.number().int().positive().default(465),
  SMTP_FALLBACK_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform(val => val === 'true'),
  SMTP_FALLBACK_USER: z.string().optional(),
  SMTP_FALLBACK_PASS: z.string().optional(),
  SMTP_FALLBACK_FROM: z.string().optional(),

  // Voice Notes Private Audio Storage
  VOICE_STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  VOICE_STORAGE_LOCAL_DIR: z.string().min(1).default('./storage/voice-notes'),
  VOICE_MAX_FILE_BYTES: z.coerce.number().int().min(1024).max(104857600).default(52428800),
  VOICE_USER_QUOTA_BYTES: z.coerce.number().int().min(1048576).default(524288000),
  VOICE_SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  VOICE_TOKEN_SECRET: z.string().optional(),
});

export type AppEnv = z.infer<typeof envSchema> & {
  corsOriginsList: string[];
};

export function parseEnv(rawEnv: Record<string, string | undefined>): AppEnv {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const issues = result.error.issues
      .map(i => `${i.path.join('.') || 'env'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  const data = result.data;
  if (data.NODE_ENV === 'production' && data.ALLOW_LOCALHOST_HTTP_LINKS) {
    throw new Error(
      'Invalid environment configuration: ALLOW_LOCALHOST_HTTP_LINKS must be false in production',
    );
  }

  const corsOriginsList = data.CORS_ORIGINS.split(',')
    .map(origin => origin.trim())
    .filter(Boolean);

  return {
    ...data,
    corsOriginsList,
  };
}

let cachedEnv: AppEnv | null = null;

export function parseMeetingReminderOffsetsMinutes(raw?: string): number[] {
  const source = (raw ?? '1440,30').trim();
  const parsed = source
    .split(',')
    .map(part => Number(part.trim()))
    .filter(num => Number.isInteger(num) && num >= 1 && num <= 10080);

  if (parsed.length === 0) {
    return [1440, 30];
  }

  return Array.from(new Set(parsed)).sort((a, b) => b - a);
}

export function loadEnv(): AppEnv {
  if (cachedEnv) {
    return cachedEnv;
  }
  dotenv.config();
  cachedEnv = parseEnv(process.env);
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
