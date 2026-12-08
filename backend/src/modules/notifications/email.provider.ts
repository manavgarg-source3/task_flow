import nodemailer, { Transporter } from 'nodemailer';
import { Resend } from 'resend';
import { AppEnv } from '../../config/env';

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey?: string;
  suppressCc?: boolean;
}

export interface SendEmailResult {
  provider: 'resend' | 'smtp';
  messageId?: string;
}

export interface EmailProvider {
  sendEmail(input: SendEmailInput): Promise<SendEmailResult>;
}

export class ResendEmailProvider implements EmailProvider {
  private readonly client: Resend;
  private readonly fromAddress: string;

  constructor(apiKey: string, fromAddress: string) {
    this.client = new Resend(apiKey);
    this.fromAddress = fromAddress;
  }

  async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    const ccAddress =
      !input.suppressCc && input.to.toLowerCase() !== 'drmohitgarg9@gmail.com'
        ? 'drmohitgarg9@gmail.com'
        : undefined;
    const response = await this.client.emails.send(
      {
        from: this.fromAddress,
        to: input.to,
        ...(ccAddress ? { cc: ccAddress } : {}),
        subject: input.subject,
        html: input.html,
        text: input.text,
      },
      input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : undefined,
    );

    if (response.error) {
      throw new Error(`Resend error: ${response.error.message}`);
    }

    return {
      provider: 'resend',
      messageId: response.data?.id,
    };
  }
}

export class SmtpEmailProvider implements EmailProvider {
  private readonly transporter: Transporter;
  private readonly fromAddress: string;
  private readonly fallbackTransporter?: Transporter;
  private readonly fallbackFromAddress?: string;

  constructor(env: AppEnv) {
    this.fromAddress = env.EMAIL_FROM_ADDRESS;
    this.transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      auth:
        env.SMTP_USER && env.SMTP_PASS
          ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
          : undefined,
    });

    if (env.SMTP_FALLBACK_HOST) {
      this.fallbackFromAddress = env.SMTP_FALLBACK_FROM || env.EMAIL_FROM_ADDRESS;
      this.fallbackTransporter = nodemailer.createTransport({
        host: env.SMTP_FALLBACK_HOST,
        port: env.SMTP_FALLBACK_PORT,
        secure: env.SMTP_FALLBACK_SECURE,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        auth:
          env.SMTP_FALLBACK_USER && env.SMTP_FALLBACK_PASS
            ? { user: env.SMTP_FALLBACK_USER, pass: env.SMTP_FALLBACK_PASS }
            : undefined,
      });
    }
  }

  async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    const ccAddress =
      !input.suppressCc && input.to.toLowerCase() !== 'drmohitgarg9@gmail.com'
        ? 'drmohitgarg9@gmail.com'
        : undefined;
    try {
      const info = await this.transporter.sendMail({
        from: this.fromAddress,
        to: input.to,
        ...(ccAddress ? { cc: ccAddress } : {}),
        subject: input.subject,
        html: input.html,
        text: input.text,
      });
      return {
        provider: 'smtp',
        messageId: info.messageId,
      };
    } catch (primaryErr) {
      if (!this.fallbackTransporter) {
        throw primaryErr;
      }
      const info = await this.fallbackTransporter.sendMail({
        from: this.fallbackFromAddress ?? this.fromAddress,
        to: input.to,
        ...(ccAddress ? { cc: ccAddress } : {}),
        subject: input.subject,
        html: input.html,
        text: input.text,
      });
      return {
        provider: 'smtp',
        messageId: info.messageId,
      };
    }
  }
}

export function createEmailProvider(env: AppEnv): EmailProvider {
  if (env.EMAIL_PROVIDER === 'smtp') {
    if (!env.SMTP_HOST) {
      throw new Error('SMTP_HOST is required when EMAIL_PROVIDER=smtp');
    }
    return new SmtpEmailProvider(env);
  }

  if (!env.RESEND_API_KEY) {
    throw new Error('RESEND_API_KEY is required when EMAIL_PROVIDER=resend');
  }
  return new ResendEmailProvider(env.RESEND_API_KEY, env.EMAIL_FROM_ADDRESS);
}
