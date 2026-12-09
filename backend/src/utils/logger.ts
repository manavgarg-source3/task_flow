import pino from 'pino';

export function createLogger(level: string = 'info', nodeEnv: string = 'development') {
  return pino({
    level: nodeEnv === 'test' ? 'silent' : level,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        '*.password',
        '*.initialPassword',
        '*.currentPassword',
        '*.newPassword',
        '*.passwordHash',
        '*.token',
        '*.refreshToken',
        '*.accessToken',
        '*.secret',
        '*.DATABASE_URL',
        '*.SMTP_PASS',
        '*.RESEND_API_KEY',
        '*.FIREBASE_PRIVATE_KEY',
        '*.invitationToken',
        '*.content',
        '*.previousContent',
      ],
      censor: '[REDACTED]',
    },
    formatters: {
      level: label => ({ level: label }),
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

export const logger = createLogger(
  process.env.LOG_LEVEL ?? 'info',
  process.env.NODE_ENV ?? 'development',
);
