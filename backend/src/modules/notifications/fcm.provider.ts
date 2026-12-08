import { App, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { AppEnv } from '../../config/env';

export interface SendPushInput {
  tokens: string[];
  title: string;
  body: string;
  data?: Record<string, string>;
  dataOnlyAndroid?: boolean;
  android?: {
    channelId?: string;
    sound?: string;
    priority?: 'high' | 'normal';
    ttlSeconds?: number;
    visibility?: 'private' | 'public' | 'secret';
  };
  apns?: {
    sound?: string;
    category?: string;
    expirationUnixSeconds?: number;
  };
}

export interface SendPushResult {
  successCount: number;
  invalidTokens: string[];
  transientErrors: string[];
}

export interface PushProvider {
  sendPush(input: SendPushInput): Promise<SendPushResult>;
}

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

export class FcmPushProvider implements PushProvider {
  private readonly app: App;

  constructor(env: AppEnv) {
    if (
      !env.FIREBASE_PROJECT_ID ||
      !env.FIREBASE_CLIENT_EMAIL ||
      !env.FIREBASE_PRIVATE_KEY
    ) {
      throw new Error(
        'Firebase Admin credentials (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY) are required',
      );
    }

    const appName = 'taskflow-fcm';
    const existing = getApps().find(a => a.name === appName);
    this.app =
      existing ??
      initializeApp(
        {
          credential: cert({
            projectId: env.FIREBASE_PROJECT_ID,
            clientEmail: env.FIREBASE_CLIENT_EMAIL,
            privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
          }),
        },
        appName,
      );
  }

  async sendPush(input: SendPushInput): Promise<SendPushResult> {
    if (input.tokens.length === 0) {
      return { successCount: 0, invalidTokens: [], transientErrors: [] };
    }

    const response = await getMessaging(this.app).sendEachForMulticast({
      tokens: input.tokens,
      ...(input.dataOnlyAndroid
        ? {}
        : {
            notification: {
              title: input.title,
              body: input.body,
            },
          }),
      data: input.dataOnlyAndroid
        ? {
            title: input.title,
            body: input.body,
            ...(input.data ?? {}),
          }
        : input.data,
      ...(input.android
        ? {
            android: {
              priority: input.android.priority ?? 'high',
              ...(input.android.ttlSeconds !== undefined
                ? { ttl: Math.max(0, input.android.ttlSeconds) * 1000 }
                : {}),
              ...(input.dataOnlyAndroid
                ? {}
                : {
                    notification: {
                      ...(input.android.channelId ? { channelId: input.android.channelId } : {}),
                      ...(input.android.sound ? { sound: input.android.sound } : {}),
                      ...(input.android.visibility ? { visibility: input.android.visibility } : {}),
                    },
                  }),
            },
          }
        : {}),
      ...(input.apns
        ? {
            apns: {
              headers: {
                'apns-priority': '10',
                ...(input.apns.expirationUnixSeconds !== undefined
                  ? { 'apns-expiration': String(input.apns.expirationUnixSeconds) }
                  : {}),
              },
              payload: {
                aps: {
                  ...(input.dataOnlyAndroid
                    ? {
                        alert: {
                          title: input.title,
                          body: input.body,
                        },
                      }
                    : {}),
                  ...(input.apns.sound ? { sound: input.apns.sound } : {}),
                  ...(input.apns.category ? { category: input.apns.category } : {}),
                },
              },
            },
          }
        : {}),
    });

    const invalidTokens: string[] = [];
    const transientErrors: string[] = [];

    response.responses.forEach((res, idx) => {
      if (!res.success && res.error) {
        if (INVALID_TOKEN_CODES.has(res.error.code)) {
          invalidTokens.push(input.tokens[idx]);
        } else {
          transientErrors.push(`${res.error.code}: ${res.error.message}`);
        }
      }
    });

    return {
      successCount: response.successCount,
      invalidTokens,
      transientErrors,
    };
  }
}
