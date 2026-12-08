import * as Keychain from 'react-native-keychain';

const REFRESH_TOKEN_SERVICE = 'com.taskflow.auth.refresh_token';
const REFRESH_TOKEN_USERNAME = 'taskflow_refresh_token';

let inMemoryAccessToken: string | null = null;
let inMemoryRefreshToken: string | null = null;
let persistRefreshToken = true;

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function isRefreshTokenPersistent(): boolean {
  return persistRefreshToken;
}

function isValidStoredToken(token: unknown): token is string {
  return typeof token === 'string' && token.trim().length > 0;
}

export async function getRefreshToken(): Promise<string | null> {
  if (inMemoryRefreshToken) {
    return inMemoryRefreshToken;
  }

  try {
    const creds = await Keychain.getGenericPassword({
      service: REFRESH_TOKEN_SERVICE,
    });
    if (creds && isValidStoredToken(creds.password)) {
      persistRefreshToken = true;
      return creds.password;
    }
    if (creds) {
      // Corrupted or invalid Keychain entry: purge cleanly
      await Keychain.resetGenericPassword({
        service: REFRESH_TOKEN_SERVICE,
      }).catch(() => {});
    }
    return null;
  } catch {
    return null;
  }
}

export interface SetRefreshTokenOptions {
  persist?: boolean;
}

export async function setRefreshToken(
  token: string,
  options: SetRefreshTokenOptions = {},
): Promise<void> {
  const shouldPersist = options.persist ?? persistRefreshToken;
  persistRefreshToken = shouldPersist;

  if (!shouldPersist) {
    // Remember Me disabled: keep refresh token strictly in memory for current session only
    inMemoryRefreshToken = token;
    try {
      await Keychain.resetGenericPassword({
        service: REFRESH_TOKEN_SERVICE,
      });
    } catch {
      // Ignore cleanup failures
    }
    return;
  }

  inMemoryRefreshToken = null;
  const accessible = Keychain.ACCESSIBLE?.WHEN_UNLOCKED_THIS_DEVICE_ONLY;
  const storage = (Keychain as unknown as { STORAGE_TYPE?: { AES_GCM?: unknown } })
    .STORAGE_TYPE?.AES_GCM;

  try {
    await Keychain.setGenericPassword(REFRESH_TOKEN_USERNAME, token, {
      service: REFRESH_TOKEN_SERVICE,
      ...(accessible ? { accessible } : {}),
      ...(storage ? { storage: storage as Keychain.STORAGE_TYPE } : {}),
    });
  } catch {
    // Fallback without explicit storage override if device/OS rejects AES_GCM option
    await Keychain.setGenericPassword(REFRESH_TOKEN_USERNAME, token, {
      service: REFRESH_TOKEN_SERVICE,
      ...(accessible ? { accessible } : {}),
    });
  }
}

export async function clearTokens(): Promise<void> {
  inMemoryAccessToken = null;
  inMemoryRefreshToken = null;
  persistRefreshToken = true;
  try {
    await Keychain.resetGenericPassword({
      service: REFRESH_TOKEN_SERVICE,
    });
  } catch {
    // Ignore keychain reset errors on sign out
  }
}
