import axios from 'axios';
import * as Keychain from 'react-native-keychain';
import { queryClient } from '../src/app/providers/AppProviders';
import { setApiBaseUrl } from '../src/config/env';
import authReducer, {
  setSession,
  signOut,
} from '../src/features/auth/authSlice';
import {
  apiClient,
  ApiClientError,
  registerSessionExpiredHandler,
} from '../src/services/apiClient';
import {
  login,
  logout,
  logoutAll,
  restoreSession,
} from '../src/services/authService';
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  setAccessToken,
  setRefreshToken,
} from '../src/services/tokenStorage';

let mockKeychainStore: { password: string } | false = false;

jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WhenUnlockedThisDeviceOnly',
  },
  STORAGE_TYPE: {
    AES_GCM: 'KeystoreAESGCM',
  },
  setGenericPassword: jest.fn(async (_user: string, pass: string) => {
    mockKeychainStore = { password: pass };
    return true;
  }),
  getGenericPassword: jest.fn(async () => mockKeychainStore),
  resetGenericPassword: jest.fn(async () => {
    mockKeychainStore = false;
    return true;
  }),
}));

describe('Persistent Login (Keystore/Keychain & Remember Me)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockKeychainStore = false;
    await clearTokens();
    queryClient.clear();
    setApiBaseUrl('https://api.taskflow.app/api/v1');
  });

  it('1. Successful login stores access token in memory and refresh token in Keychain', async () => {
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          accessToken: 'acc-login-1',
          refreshToken: 'ref-login-1',
          user: {
            id: 'u1',
            email: 'admin@taskflow.test',
            fullName: 'Admin One',
            role: 'ADMIN',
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
            fullName: 'Admin One',
            role: 'ADMIN',
            mustChangePassword: false,
          },
        },
      },
    });

    const result = await login('admin@taskflow.test', 'Secret123!', {
      rememberMe: true,
    });
    expect(result.user.role).toBe('ADMIN');
    expect(getAccessToken()).toBe('acc-login-1');
    expect(await getRefreshToken()).toBe('ref-login-1');
    expect(Keychain.setGenericPassword).toHaveBeenCalledWith(
      'taskflow_refresh_token',
      'ref-login-1',
      expect.objectContaining({
        accessible: 'WhenUnlockedThisDeviceOnly',
      }),
    );

    postSpy.mockRestore();
    getSpy.mockRestore();
  });

  it('2. Automatic login after application restart restores session when in-memory token is gone', async () => {
    await setRefreshToken('ref-persisted-restart', { persist: true });
    setAccessToken(null); // Simulate OS process restart wiping memory

    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          accessToken: 'acc-restored',
          refreshToken: 'ref-rotated-1',
        },
      },
    });
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          user: {
            id: 'u-emp',
            email: 'emp@taskflow.test',
            fullName: 'Emp One',
            role: 'EMPLOYEE',
            mustChangePassword: false,
          },
        },
      },
    });

    const user = await restoreSession();
    expect(user?.id).toBe('u-emp');
    expect(getAccessToken()).toBe('acc-restored');
    expect(await getRefreshToken()).toBe('ref-rotated-1');

    postSpy.mockRestore();
    getSpy.mockRestore();
  });

  it('3. Access-token refresh retries original request after 401 and updates access token', async () => {
    setAccessToken('acc-expired');
    await setRefreshToken('ref-valid-1', { persist: true });

    const axiosPostSpy = jest.spyOn(axios, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          accessToken: 'acc-fresh',
          refreshToken: 'ref-valid-2',
        },
      },
    });

    // Mock adapter on apiClient so retried call resolves cleanly
    const origAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = jest.fn(async config => ({
      data: { success: true, data: { retriedWith: config.headers?.Authorization } },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }));

    const rejectedHandler = (
      apiClient.interceptors.response as unknown as {
        handlers: Array<{ rejected: (err: unknown) => Promise<unknown> }>;
      }
    ).handlers[0].rejected;

    const retryResult = (await rejectedHandler({
      config: { url: '/employee/tasks', headers: {} },
      response: { status: 401, data: {} },
    })) as { data: { data: { retriedWith: string } } };

    expect(retryResult.data.data.retriedWith).toBe('Bearer acc-fresh');
    expect(getAccessToken()).toBe('acc-fresh');

    apiClient.defaults.adapter = origAdapter;
    axiosPostSpy.mockRestore();
  });

  it('4. Refresh-token rotation replaces old Keychain token with new rotated token', async () => {
    await setRefreshToken('ref-v1', { persist: true });

    const axiosPostSpy = jest.spyOn(axios, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: { accessToken: 'acc-v2', refreshToken: 'ref-v2' },
      },
    });

    const origAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = jest.fn(async config => ({
      data: { success: true },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }));

    const rejectedHandler = (
      apiClient.interceptors.response as unknown as {
        handlers: Array<{ rejected: (err: unknown) => Promise<unknown> }>;
      }
    ).handlers[0].rejected;

    await rejectedHandler({
      config: { url: '/admin/dashboard', headers: {} },
      response: { status: 401, data: {} },
    });

    expect(await getRefreshToken()).toBe('ref-v2');
    expect(mockKeychainStore).toEqual({ password: 'ref-v2' });

    apiClient.defaults.adapter = origAdapter;
    axiosPostSpy.mockRestore();
  });

  it('5. Concurrent 401 responses trigger only one shared refresh request', async () => {
    await setRefreshToken('ref-concurrent', { persist: true });

    const axiosPostSpy = jest.spyOn(axios, 'post').mockImplementation(
      () =>
        new Promise(resolve =>
          setTimeout(
            () =>
              resolve({
                data: {
                  success: true,
                  data: {
                    accessToken: 'acc-shared',
                    refreshToken: 'ref-shared-next',
                  },
                },
              }),
            20,
          ),
        ),
    );

    const origAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = jest.fn(async config => ({
      data: { success: true },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }));

    const rejectedHandler = (
      apiClient.interceptors.response as unknown as {
        handlers: Array<{ rejected: (err: unknown) => Promise<unknown> }>;
      }
    ).handlers[0].rejected;

    await Promise.all([
      rejectedHandler({
        config: { url: '/tasks/1', headers: {} },
        response: { status: 401, data: {} },
      }),
      rejectedHandler({
        config: { url: '/tasks/2', headers: {} },
        response: { status: 401, data: {} },
      }),
      rejectedHandler({
        config: { url: '/notifications', headers: {} },
        response: { status: 401, data: {} },
      }),
    ]);

    expect(axiosPostSpy).toHaveBeenCalledTimes(1);
    expect(await getRefreshToken()).toBe('ref-shared-next');

    apiClient.defaults.adapter = origAdapter;
    axiosPostSpy.mockRestore();
  });

  it('6. Invalid refresh token and corrupted Keychain data purge storage cleanly', async () => {
    // Corrupted/blank Keychain entry should be purged safely
    mockKeychainStore = { password: '   ' };
    expect(await getRefreshToken()).toBeNull();
    expect(Keychain.resetGenericPassword).toHaveBeenCalled();

    // Server rejecting refresh token
    await setRefreshToken('ref-tampered-invalid', { persist: true });
    const postSpy = jest.spyOn(apiClient, 'post').mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 401,
        data: { error: { code: 'UNAUTHORIZED', message: 'Token reuse detected' } },
      },
    });

    await expect(restoreSession()).rejects.toMatchObject({
      status: 401,
      message: 'Your session has expired. Please log in again.',
    });
    expect(await getRefreshToken()).toBeNull();
    postSpy.mockRestore();
  });

  it('7. Expired session triggers session-expired handler and stores notice in Redux auth state', async () => {
    const expiredHandler = jest.fn();
    registerSessionExpiredHandler(expiredHandler);
    await setRefreshToken('ref-expired-token', { persist: true });
    queryClient.setQueryData(['sensitive', 'tasks'], [{ id: 't1' }]);

    const axiosPostSpy = jest.spyOn(axios, 'post').mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 401,
        data: { error: { code: 'TOKEN_EXPIRED', message: 'Expired' } },
      },
    });

    const rejectedHandler = (
      apiClient.interceptors.response as unknown as {
        handlers: Array<{ rejected: (err: unknown) => Promise<unknown> }>;
      }
    ).handlers[0].rejected;

    await expect(
      rejectedHandler({
        config: { url: '/admin/tasks', headers: {} },
        response: { status: 401, data: {} },
      }),
    ).rejects.toBeInstanceOf(ApiClientError);

    expect(expiredHandler).toHaveBeenCalledWith(
      'Your session has expired. Please log in again.',
    );
    expect(await getRefreshToken()).toBeNull();

    const signedOutState = authReducer(
      undefined,
      signOut({ notice: 'Your session has expired. Please log in again.' }),
    );
    expect(signedOutState.isAuthenticated).toBe(false);
    expect(signedOutState.sessionNotice).toBe(
      'Your session has expired. Please log in again.',
    );

    axiosPostSpy.mockRestore();
  });

  it('8. Logout revokes backend session, deletes Keychain token, clears memory and Query cache (including offline)', async () => {
    setAccessToken('acc-active');
    await setRefreshToken('ref-active', { persist: true });
    queryClient.setQueryData(['admin', 'dashboard'], { totalTasks: 10 });

    const postSpy = jest
      .spyOn(apiClient, 'post')
      .mockResolvedValueOnce({ data: { success: true } });

    const resOnline = await logout();
    expect(resOnline.serverRevoked).toBe(true);
    expect(postSpy).toHaveBeenCalledWith('/auth/logout', {
      refreshToken: 'ref-active',
    });
    expect(getAccessToken()).toBeNull();
    expect(await getRefreshToken()).toBeNull();
    expect(queryClient.getQueryData(['admin', 'dashboard'])).toBeUndefined();

    // Offline logout still clears local credentials & cache
    setAccessToken('acc-offline');
    await setRefreshToken('ref-offline', { persist: true });
    queryClient.setQueryData(['employee', 'dashboard'], { total: 4 });
    postSpy.mockRejectedValueOnce(new Error('Network offline'));

    const resOffline = await logout();
    expect(resOffline.serverRevoked).toBe(false);
    expect(getAccessToken()).toBeNull();
    expect(await getRefreshToken()).toBeNull();
    expect(queryClient.getQueryData(['employee', 'dashboard'])).toBeUndefined();

    postSpy.mockRestore();
  });

  it('9. Logout All Sessions calls /auth/logout-all and clears local storage & Query cache', async () => {
    setAccessToken('acc-all');
    await setRefreshToken('ref-all', { persist: true });
    queryClient.setQueryData(['notifications', 1], { unreadCount: 3 });

    const postSpy = jest
      .spyOn(apiClient, 'post')
      .mockResolvedValueOnce({ data: { success: true, data: { revokedCount: 3 } } });

    const res = await logoutAll();
    expect(res.serverRevoked).toBe(true);
    expect(postSpy).toHaveBeenCalledWith('/auth/logout-all');
    expect(getAccessToken()).toBeNull();
    expect(await getRefreshToken()).toBeNull();
    expect(queryClient.getQueryData(['notifications', 1])).toBeUndefined();

    postSpy.mockRestore();
  });

  it('10. Mandatory password change flag is preserved across session restoration and auth state', async () => {
    await setRefreshToken('ref-first-login', { persist: true });
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: { accessToken: 'acc-temp', refreshToken: 'ref-temp-2' },
      },
    });
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          user: {
            id: 'u-first',
            email: 'new@taskflow.test',
            fullName: 'New User',
            role: 'EMPLOYEE',
            mustChangePassword: true,
          },
        },
      },
    });

    const user = await restoreSession();
    expect(user?.mustChangePassword).toBe(true);
    const state = authReducer(undefined, setSession(user!));
    expect(state.isAuthenticated).toBe(true);
    expect(state.user?.mustChangePassword).toBe(true);

    postSpy.mockRestore();
    getSpy.mockRestore();
  });

  it('11. Admin session restoration retrieves ADMIN role from /auth/me', async () => {
    await setRefreshToken('ref-admin', { persist: true });
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: { accessToken: 'acc-admin', refreshToken: 'ref-admin-2' },
      },
    });
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          user: {
            id: 'admin-1',
            email: 'admin@taskflow.test',
            fullName: 'Admin Boss',
            role: 'ADMIN',
            mustChangePassword: false,
          },
        },
      },
    });

    const user = await restoreSession();
    expect(user?.role).toBe('ADMIN');
    postSpy.mockRestore();
    getSpy.mockRestore();
  });

  it('12. Employee session restoration retrieves EMPLOYEE role from /auth/me', async () => {
    await setRefreshToken('ref-emp', { persist: true });
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: { accessToken: 'acc-emp', refreshToken: 'ref-emp-2' },
      },
    });
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          user: {
            id: 'emp-1',
            email: 'emp@taskflow.test',
            fullName: 'Satyam',
            role: 'EMPLOYEE',
            mustChangePassword: false,
          },
        },
      },
    });

    const user = await restoreSession();
    expect(user?.role).toBe('EMPLOYEE');
    postSpy.mockRestore();
    getSpy.mockRestore();
  });

  it('13. Deactivated account rejects session restoration and clears tokens', async () => {
    await setRefreshToken('ref-deactivated', { persist: true });
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: { accessToken: 'acc-d', refreshToken: 'ref-d-2' },
      },
    });
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          user: {
            id: 'emp-deact',
            email: 'deact@taskflow.test',
            fullName: 'Former Emp',
            role: 'EMPLOYEE',
            isActive: false,
          },
        },
      },
    });

    await expect(restoreSession()).rejects.toMatchObject({
      code: 'ACCOUNT_DEACTIVATED',
    });
    expect(await getRefreshToken()).toBeNull();

    postSpy.mockRestore();
    getSpy.mockRestore();
  });

  it('14. Remember Me enabled stores refresh token securely in Keychain', async () => {
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          accessToken: 'acc-rem-on',
          refreshToken: 'ref-rem-on',
          user: {
            id: 'u14',
            email: 'u14@taskflow.test',
            fullName: 'User 14',
            role: 'EMPLOYEE',
          },
        },
      },
    });
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          user: {
            id: 'u14',
            email: 'u14@taskflow.test',
            fullName: 'User 14',
            role: 'EMPLOYEE',
          },
        },
      },
    });

    await login('u14@taskflow.test', 'Pass123!', { rememberMe: true });
    expect(Keychain.setGenericPassword).toHaveBeenCalledTimes(1);
    expect(mockKeychainStore).toEqual({ password: 'ref-rem-on' });

    postSpy.mockRestore();
    getSpy.mockRestore();
  });

  it('15. Remember Me disabled keeps token in-session only, clears Keychain, and requires login after restart', async () => {
    // Seed pre-existing Keychain token to prove Remember Me = false clears it
    mockKeychainStore = { password: 'old-persisted-token' };

    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          accessToken: 'acc-rem-off',
          refreshToken: 'ref-session-only',
          user: {
            id: 'u15',
            email: 'u15@taskflow.test',
            fullName: 'User 15',
            role: 'EMPLOYEE',
          },
        },
      },
    });
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          user: {
            id: 'u15',
            email: 'u15@taskflow.test',
            fullName: 'User 15',
            role: 'EMPLOYEE',
          },
        },
      },
    });

    await login('u15@taskflow.test', 'Pass123!', { rememberMe: false });
    expect(Keychain.setGenericPassword).not.toHaveBeenCalled();
    expect(Keychain.resetGenericPassword).toHaveBeenCalled();
    expect(mockKeychainStore).toBe(false);
    // Available during current session for in-app 401 refresh
    expect(await getRefreshToken()).toBe('ref-session-only');

    // Simulate app process termination: clear JS memory via reset of Keychain-backed store check
    await clearTokens();
    expect(await restoreSession()).toBeNull();

    postSpy.mockRestore();
    getSpy.mockRestore();
  });
});
