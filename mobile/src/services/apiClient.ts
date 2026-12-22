import axios, { AxiosError, AxiosRequestConfig } from 'axios';
import { getApiBaseUrl } from '../config/env';
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  isRefreshTokenPersistent,
  setAccessToken,
  setRefreshToken,
} from './tokenStorage';

export interface ApiErrorDetail {
  field?: string;
  issue: string;
}

export interface NormalizedApiError {
  status: number;
  code: string;
  message: string;
  details?: ApiErrorDetail[];
  isNetworkError: boolean;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorDetail[];
  readonly isNetworkError: boolean;

  constructor(err: NormalizedApiError) {
    super(err.message);
    this.name = 'ApiClientError';
    this.status = err.status;
    this.code = err.code;
    this.details = err.details;
    this.isNetworkError = err.isNetworkError;
  }
}

export function normalizeApiError(error: unknown): ApiClientError {
  if (error instanceof ApiClientError) {
    return error;
  }
  if (axios.isAxiosError(error)) {
    const axiosErr = error as AxiosError<{
      error?: { code?: string; message?: string; details?: ApiErrorDetail[] };
      message?: string;
    }>;

    if (!axiosErr.response) {
      return new ApiClientError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: 'Unable to connect. Please check your internet connection and try again.',
        isNetworkError: true,
      });
    }

    const status = axiosErr.response.status;
    const payload = axiosErr.response.data;
    const code = payload?.error?.code ?? `HTTP_${status}`;

    let message: string;
    if (status >= 500 || code === 'INTERNAL_ERROR') {
      message = 'The service is temporarily unavailable. Please try again shortly.';
    } else if (status === 429 || code === 'RATE_LIMITED') {
      message = 'Too many requests. Please wait a moment and try again.';
    } else if (status === 404) {
      const serverMsg = payload?.error?.message ?? payload?.message;
      message =
        typeof serverMsg === 'string' &&
        serverMsg.trim().length > 0 &&
        serverMsg.length <= 160 &&
        !/prisma|sql|exception|stack|syntax|cannot get|not found/i.test(serverMsg)
          ? serverMsg
          : "This section isn't available right now.";
    } else {
      const serverMsg = payload?.error?.message ?? payload?.message;
      message =
        typeof serverMsg === 'string' &&
        serverMsg.trim().length > 0 &&
        serverMsg.length <= 160 &&
        !/prisma|sql|exception|stack|syntax/i.test(serverMsg)
          ? serverMsg
          : 'Request could not be completed. Please try again.';
    }

    return new ApiClientError({
      status,
      code,
      message,
      details: status < 500 ? payload?.error?.details : undefined,
      isNetworkError: false,
    });
  }

  return new ApiClientError({
    status: 0,
    code: 'UNKNOWN_ERROR',
    message: 'Something went wrong. Please try again.',
    isNetworkError: false,
  });
}

type SessionExpiredHandler = (reason?: string) => void;
let onSessionExpired: SessionExpiredHandler | null = null;
type TokenRefreshedHandler = (newAccessToken: string) => void;
let onTokenRefreshed: TokenRefreshedHandler | null = null;

export function registerSessionExpiredHandler(handler: SessionExpiredHandler): void {
  onSessionExpired = handler;
}

export function registerTokenRefreshedHandler(handler: TokenRefreshedHandler): void {
  onTokenRefreshed = handler;
}

let activeRefreshPromise: Promise<string> | null = null;

export function runWithSingleFlightRefresh(
  executor: () => Promise<string>,
): Promise<string> {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }
  activeRefreshPromise = executor().finally(() => {
    activeRefreshPromise = null;
  });
  return activeRefreshPromise;
}

export async function refreshAccessTokenShared(): Promise<string> {
  return runWithSingleFlightRefresh(async () => {
    const currentRefreshToken = await getRefreshToken();
    if (!currentRefreshToken) {
      throw new ApiClientError({
        status: 401,
        code: 'NO_REFRESH_TOKEN',
        message: 'Your session has expired. Please log in again.',
        isNetworkError: false,
      });
    }

    const response = await axios.post<{
      success: boolean;
      data: { accessToken: string; refreshToken: string };
    }>(
      `${getApiBaseUrl()}/auth/refresh`,
      { refreshToken: currentRefreshToken },
      {
        timeout: 15000,
        headers: {
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true',
        },
      },
    );

    const { accessToken, refreshToken } = response.data.data;
    setAccessToken(accessToken);
    await setRefreshToken(refreshToken, {
      persist: isRefreshTokenPersistent(),
    });
    onTokenRefreshed?.(accessToken);
    return accessToken;
  });
}

export const apiClient = axios.create({
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
    'ngrok-skip-browser-warning': 'true',
  },
});

apiClient.interceptors.request.use(config => {
  config.baseURL = getApiBaseUrl();
  const token = getAccessToken();
  if (token) {
    config.headers = config.headers ?? {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

interface RetryableRequestConfig extends AxiosRequestConfig {
  _retry?: boolean;
}

apiClient.interceptors.response.use(
  response => response,
  async error => {
    const originalRequest = error?.config as RetryableRequestConfig | undefined;
    const status = error?.response?.status;
    const errorCode = error?.response?.data?.error?.code as string | undefined;
    const url = originalRequest?.url ?? '';

    const isAuthLifecycleEndpoint =
      url.includes('/auth/login') ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/logout');

    if (status === 403 && errorCode === 'ACCOUNT_DEACTIVATED') {
      await clearTokens();
      onSessionExpired?.(
        'Your account has been deactivated. Contact your administrator.',
      );
      return Promise.reject(normalizeApiError(error));
    }

    if (
      status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !isAuthLifecycleEndpoint
    ) {
      originalRequest._retry = true;
      try {
        const newAccessToken = await refreshAccessTokenShared();
        originalRequest.headers = originalRequest.headers ?? {};
        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        return apiClient(originalRequest);
      } catch (refreshError) {
        const normalizedRefresh = normalizeApiError(refreshError);
        await clearTokens();
        const expiryMessage =
          normalizedRefresh.code === 'ACCOUNT_DEACTIVATED'
            ? normalizedRefresh.message
            : 'Your session has expired. Please log in again.';
        onSessionExpired?.(expiryMessage);
        return Promise.reject(normalizedRefresh);
      }
    }

    return Promise.reject(normalizeApiError(error));
  },
);
