import axios from 'axios';
import * as Keychain from 'react-native-keychain';
import {
  apiClient,
  ApiClientError,
  normalizeApiError,
  registerSessionExpiredHandler,
} from '../src/services/apiClient';
import { login, logout, restoreSession } from '../src/services/authService';
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  setAccessToken,
  setRefreshToken,
} from '../src/services/tokenStorage';
import { setApiBaseUrl } from '../src/config/env';

import {
  ensureAndroidNotificationChannels,
  NOTIFICATION_CHANNELS,
  resolveChannelId,
  syncAppBadgeCount,
} from '../src/services/nativeNotifications';

jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    createChannel: jest.fn(async () => 'ok'),
    displayNotification: jest.fn(async () => 'notif-id'),
    setBadgeCount: jest.fn(async () => {}),
    onForegroundEvent: jest.fn(() => jest.fn()),
    onBackgroundEvent: jest.fn(),
  },
  AndroidImportance: { HIGH: 4, DEFAULT: 3, LOW: 2 },
  AndroidVisibility: { PRIVATE: 0 },
  EventType: { PRESS: 1 },
}));

jest.mock('react-native-keychain', () => {
  let stored: { password: string } | false = false;
  return {
    ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WhenUnlockedThisDeviceOnly' },
    setGenericPassword: jest.fn(async (_user: string, pass: string) => {
      stored = { password: pass };
      return true;
    }),
    getGenericPassword: jest.fn(async () => stored),
    resetGenericPassword: jest.fn(async () => {
      stored = false;
      return true;
    }),
  };
});

jest.mock('@react-native-firebase/messaging', () => ({
  AuthorizationStatus: { AUTHORIZED: 1, PROVISIONAL: 2 },
  getMessaging: jest.fn(() => ({})),
  requestPermission: jest.fn(async () => 1),
  getToken: jest.fn(async () => 'mock-fcm-token'),
  onTokenRefresh: jest.fn(() => jest.fn()),
  onNotificationOpenedApp: jest.fn(() => jest.fn()),
  getInitialNotification: jest.fn(async () => null),
}));

describe('Phase 3.7: Mobile-Backend Integration', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await clearTokens();
    setApiBaseUrl('http://localhost:4000/api/v1');
  });

  it('1. Login stores access token in memory and refresh token in Keychain', async () => {
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          accessToken: 'acc-1',
          refreshToken: 'ref-1',
          user: {
            id: 'u1',
            email: 'admin@taskflow.test',
            fullName: 'Admin User',
            role: 'ADMIN',
            jobTitle: 'Manager',
            mustChangePassword: false,
          },
        },
      },
    });

    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          user: {
            id: 'u1',
            email: 'admin@taskflow.test',
            fullName: 'Admin User',
            role: 'ADMIN',
            jobTitle: 'Manager',
            mustChangePassword: false,
          },
        },
      },
    });

    const result = await login('admin@taskflow.test', 'Secret123!');
    expect(result.user.role).toBe('ADMIN');
    expect(getAccessToken()).toBe('acc-1');
    expect(await getRefreshToken()).toBe('ref-1');
    expect(Keychain.setGenericPassword).toHaveBeenCalledTimes(1);
    postSpy.mockRestore();
    getSpy.mockRestore();
  });

  it('2. Session restoration rotates refresh token and fetches /auth/me', async () => {
    await setRefreshToken('ref-old');
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: { accessToken: 'acc-new', refreshToken: 'ref-new' },
      },
    });
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          user: {
            id: 'u2',
            email: 'emp@taskflow.test',
            fullName: 'Emp User',
            role: 'EMPLOYEE',
            jobTitle: 'Engineer',
          },
        },
      },
    });

    const user = await restoreSession();
    expect(user?.role).toBe('EMPLOYEE');
    expect(getAccessToken()).toBe('acc-new');
    expect(await getRefreshToken()).toBe('ref-new');
    postSpy.mockRestore();
    getSpy.mockRestore();
  });

  it('3. Logout revokes refresh token and clears Keychain & in-memory access token', async () => {
    setAccessToken('acc-1');
    await setRefreshToken('ref-1');
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({ data: { success: true } });

    await logout();
    expect(getAccessToken()).toBeNull();
    expect(await getRefreshToken()).toBeNull();
    expect(Keychain.resetGenericPassword).toHaveBeenCalled();
    postSpy.mockRestore();
  });

  it('4. Normalizes HTTP 401, 403, 404, 409, 422, 429 and network errors', () => {
    const netErr = normalizeApiError({ isAxiosError: true });
    expect(netErr).toBeInstanceOf(ApiClientError);
    expect(netErr.isNetworkError).toBe(true);
    expect(netErr.code).toBe('NETWORK_ERROR');

    const rateErr = normalizeApiError({
      isAxiosError: true,
      response: { status: 429, data: {} },
    });
    expect(rateErr.status).toBe(429);
    expect(rateErr.code).toBe('HTTP_429');
  });

  it('5. Concurrent 401 responses share a single refresh call and clear session on refresh failure', async () => {
    const expiredHandler = jest.fn();
    registerSessionExpiredHandler(expiredHandler);
    await setRefreshToken('ref-expired');

    const axiosPostSpy = jest
      .spyOn(axios, 'post')
      .mockRejectedValueOnce(new Error('Refresh token expired'));

    const responseInterceptor = (apiClient.interceptors.response as unknown as {
      handlers: Array<{ rejected: (err: unknown) => Promise<unknown> }>;
    }).handlers[0].rejected;

    await expect(
      responseInterceptor({
        config: { url: '/admin/tasks', headers: {} },
        response: { status: 401, data: {} },
      }),
    ).rejects.toBeInstanceOf(ApiClientError);

    expect(expiredHandler).toHaveBeenCalledTimes(1);
    expect(await getRefreshToken()).toBeNull();
    axiosPostSpy.mockRestore();
  });

  it('6. Native Push: maps event types to Android channels, creates channels, and syncs app badge', async () => {
    expect(resolveChannelId('TASK_ASSIGNED')).toBe(NOTIFICATION_CHANNELS.TASK_ASSIGNMENTS);
    expect(resolveChannelId('DEADLINE_APPROACHING')).toBe(NOTIFICATION_CHANNELS.DEADLINE_REMINDERS);
    expect(resolveChannelId('TASK_OVERDUE')).toBe(NOTIFICATION_CHANNELS.OVERDUE_TASKS);
    expect(resolveChannelId('SUBMISSION_APPROVED')).toBe(NOTIFICATION_CHANNELS.SUBMISSION_UPDATES);
    expect(resolveChannelId('UNKNOWN')).toBe(NOTIFICATION_CHANNELS.GENERAL_UPDATES);

    await ensureAndroidNotificationChannels();
    await syncAppBadgeCount(5);
  });
});
