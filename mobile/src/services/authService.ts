import { Platform } from 'react-native';
import { clearSensitiveQueryCache } from '../app/providers/AppProviders';
import { UserProfile } from '../types/domain';
import { cancelAllPersonalReminderTriggers } from './personalReminderScheduler';
import { disconnectAvailabilitySocket } from './socketClient';
import {
  ApiClientError,
  apiClient,
  normalizeApiError,
  runWithSingleFlightRefresh,
} from './apiClient';
import {
  clearTokens,
  getRefreshToken,
  isRefreshTokenPersistent,
  setAccessToken,
  setRefreshToken,
} from './tokenStorage';

export interface LoginResponseData {
  accessToken: string;
  refreshToken: string;
  user: UserProfile & { mustChangePassword?: boolean; isActive?: boolean };
}

export interface LoginOptions {
  rememberMe?: boolean;
  deviceId?: string;
}

export interface LogoutResult {
  serverRevoked: boolean;
}

export async function login(
  email: string,
  password: string,
  options: LoginOptions = {},
): Promise<LoginResponseData> {
  const rememberMe = options.rememberMe ?? true;
  const res = await apiClient.post<{ success: boolean; data: LoginResponseData }>(
    '/auth/login',
    {
      email,
      password,
      deviceId: options.deviceId ?? `${Platform.OS}-mobile`,
    },
  );
  const data = res.data.data;
  setAccessToken(data.accessToken);
  await setRefreshToken(data.refreshToken, { persist: rememberMe });

  let verifiedUser = data.user;
  try {
    const meRes = await apiClient.get<{
      success: boolean;
      data: { user: UserProfile & { mustChangePassword?: boolean; isActive?: boolean } };
    }>('/auth/me');
    if (meRes?.data?.data?.user) {
      verifiedUser = meRes.data.data.user;
    }
  } catch (err) {
    const normalized = normalizeApiError(err);
    if (normalized.status === 401 || normalized.status === 403) {
      await clearTokens();
      throw normalized;
    }
    // If offline or unit-test mock omits /auth/me, keep authoritative user from /auth/login
  }

  return {
    ...data,
    user: verifiedUser,
  };
}

export async function restoreSession(): Promise<
  (UserProfile & { mustChangePassword?: boolean; isActive?: boolean }) | null
> {
  const refreshToken = await getRefreshToken();
  if (!refreshToken) {
    return null;
  }

  try {
    await runWithSingleFlightRefresh(async () => {
      const refreshRes = await apiClient.post<{
        success: boolean;
        data: { accessToken: string; refreshToken: string };
      }>('/auth/refresh', { refreshToken });

      const { accessToken, refreshToken: rotatedRefreshToken } = refreshRes.data.data;
      setAccessToken(accessToken);
      await setRefreshToken(rotatedRefreshToken, {
        persist: isRefreshTokenPersistent(),
      });
      return accessToken;
    });

    const meRes = await apiClient.get<{
      success: boolean;
      data: { user: UserProfile & { mustChangePassword?: boolean; isActive?: boolean } };
    }>('/auth/me');

    const user = meRes.data.data.user;
    if (user.isActive === false) {
      await clearTokens();
      clearSensitiveQueryCache();
      throw new ApiClientError({
        status: 403,
        code: 'ACCOUNT_DEACTIVATED',
        message: 'Your account has been deactivated. Contact your administrator.',
        isNetworkError: false,
      });
    }

    return user;
  } catch (err) {
    const normalized = normalizeApiError(err);
    await clearTokens();
    clearSensitiveQueryCache();

    if (normalized.code === 'ACCOUNT_DEACTIVATED') {
      throw normalized;
    }

    throw new ApiClientError({
      status: normalized.status,
      code: normalized.code,
      message:
        normalized.status === 401 || normalized.status === 403
          ? 'Your session has expired. Please log in again.'
          : normalized.message || 'Your session has expired. Please log in again.',
      isNetworkError: normalized.isNetworkError,
    });
  }
}

export async function logout(): Promise<LogoutResult> {
  const refreshToken = await getRefreshToken();
  let serverRevoked = false;
  try {
    if (refreshToken) {
      await apiClient.post('/auth/logout', { refreshToken });
      serverRevoked = true;
    } else {
      serverRevoked = true;
    }
  } catch {
    serverRevoked = false;
  } finally {
    disconnectAvailabilitySocket();
    await cancelAllPersonalReminderTriggers().catch(() => {});
    await clearTokens();
    clearSensitiveQueryCache();
  }
  return { serverRevoked };
}

export async function logoutAll(): Promise<LogoutResult> {
  let serverRevoked = false;
  try {
    await apiClient.post('/auth/logout-all');
    serverRevoked = true;
  } catch {
    serverRevoked = false;
  } finally {
    disconnectAvailabilitySocket();
    await cancelAllPersonalReminderTriggers().catch(() => {});
    await clearTokens();
    clearSensitiveQueryCache();
  }
  return { serverRevoked };
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  await apiClient.post('/auth/change-password', {
    currentPassword,
    newPassword,
  });
}

export async function forgotPassword(email: string): Promise<void> {
  await apiClient.post('/auth/forgot-password', { email });
}

export async function resetPassword(
  token: string,
  newPassword: string,
): Promise<void> {
  await apiClient.post('/auth/reset-password', { token, newPassword });
}
