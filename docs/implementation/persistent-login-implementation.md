# Secure Keystore-Based Persistent Login (Remember Me) — Implementation Report

## 1. Architecture & Storage Design

| Credential / State | Storage Mechanism | Security Guarantees |
| :--- | :--- | :--- |
| **Refresh Token (`Remember Me = true`)** | `react-native-keychain` (`com.taskflow.auth.refresh_token`) | Android Keystore (`AES_GCM` where supported) / iOS Keychain (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`). Encrypted at rest; invalidated on app uninstall. |
| **Refresh Token (`Remember Me = false`)** | In-memory variable (`inMemoryRefreshToken`) | Active for the running app session only; any previous Keychain entry is deleted via `resetGenericPassword`. Restarting the app prompts login. |
| **Access Token** | In-memory variable (`inMemoryAccessToken`) | Never written to AsyncStorage, Keychain, Redux persistence, or files. Cleared on logout, expiry, or termination. |
| **User Password** | Never stored | Only submitted over HTTPS inside `POST /auth/login` and discarded immediately. |
| **Authoritative User Role & Status** | Backend `/auth/me` + Redux `auth` slice | Retrieved from PostgreSQL via `/auth/me` on login and session restoration; `mustChangePassword` and `isActive` enforced server- and client-side. |
| **Profile & Workspace Cache** | TanStack Query (`queryClient`) | Cleared immediately via `clearSensitiveQueryCache()` (`queryClient.clear()`) on `logout()`, `logoutAll()`, and session expiry. |

### Remember Me vs. 30-Day Refresh Token Policy
- The backend `RefreshToken` table retains a **30-day TTL** for issued refresh tokens.
- When **Remember Me** is disabled, TaskFlow preserves secure backend session semantics without weakening token rotation or shortening server TTL: the mobile client holds the refresh token in memory for seamless `401` access-token rotation during the active session, deletes any persisted Keychain copy, and revokes the session cleanly on explicit logout (if the app terminates without explicit logout, local memory is wiped so login is required next launch while the backend session naturally expires or can be revoked via **Sign Out All Devices**).

---

## 2. Session Lifecycle & Restoration Flow

1. **Startup (`RootNavigator` + `SplashScreen`)**:
   - `SplashScreen` displays the branded loader without any premature timer (fixing login screen flicker).
   - `RootNavigator` calls `restoreSession()`:
     1. Checks `getRefreshToken()`. Returns `null` if no persisted token exists -> `setHydrated(true)` -> shows `LoginScreen`.
     2. If found, executes `POST /auth/refresh` inside `runWithSingleFlightRefresh(...)` -> replaces the old Keychain token with the rotated token and keeps the new access token in memory.
     3. Calls `GET /auth/me` -> checks `isActive !== false`, reads `role` and `mustChangePassword`, registers FCM device token, and navigates directly to `ChangePassword`, `AdminApp`, or `EmployeeApp`.
     4. If `/auth/refresh` or `/auth/me` fails (`401`, reuse detection, expired token, or `ACCOUNT_DEACTIVATED`), purges Keychain & query cache and dispatches `signOut({ notice })` so `LoginScreen` displays `"Your session has expired. Please log in again."` (or the deactivation reason).
2. **Concurrent `401` Token Refresh**:
   - Both `restoreSession()` and Axios response interceptors share `runWithSingleFlightRefresh(...)`, preventing duplicate concurrent `/auth/refresh` requests that would trigger backend token-reuse revocation.
   - `/auth/login`, `/auth/refresh`, and `/auth/logout` are excluded from `401` retry loops to prevent infinite refresh cycles.
3. **Logout & Logout All Devices**:
   - `ProfileScreen` provides **Sign Out** (`logout()`) and **Sign Out All Devices** (`logoutAll()`):
     1. Unregisters FCM device token (`unregisterDeviceForPush()`).
     2. Calls `POST /auth/logout` (single session) or `POST /auth/logout-all` (all active user sessions).
     3. Clears Keychain, in-memory tokens, TanStack Query cache (`queryClient.clear()`), and Redux auth state even if offline, displaying a pending-revocation notice when network is unreachable.

---

## 3. Files Changed

- [tokenStorage.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/services/tokenStorage.ts) — Android Keystore / iOS Keychain persistence, in-memory Remember Me `false` mode, corrupted-token purge, access-token memory isolation.
- [apiClient.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/services/apiClient.ts) — `runWithSingleFlightRefresh`, auth-lifecycle loop guards, deactivation & expiry session handlers.
- [authService.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/services/authService.ts) — `login({ rememberMe })` with `/auth/me` check, `restoreSession()`, offline-resilient `logout()`, and `logoutAll()`.
- [AppProviders.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/app/providers/AppProviders.tsx) — Exported `queryClient` & `clearSensitiveQueryCache()`.
- [authSlice.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/auth/authSlice.ts) — `sessionNotice` & `clearSessionNotice`.
- [SplashScreen.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/auth/screens/SplashScreen.tsx) & [RootNavigator.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/app/navigation/RootNavigator.tsx) — Flicker-free session restoration before navigation.
- [LoginScreen.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/auth/screens/LoginScreen.tsx) — Warm Minimal **Remember me** checkbox + expiry notice display.
- [ProfileScreen.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/profile/screens/ProfileScreen.tsx) — **Sign Out** and **Sign Out All Devices** actions with offline feedback.
- [persistentLogin.test.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/__tests__/persistentLogin.test.ts) & [integration.test.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/__tests__/integration.test.ts) — 15 persistent-login automated test scenarios + integration suite.

---

## 4. Verification & Limitations

### Executed Checks
- **Mobile TypeScript (`npx tsc --noEmit`)**: **PASSED** (`0` errors)
- **Mobile ESLint (`npm run lint`)**: **PASSED** (`0` errors; `6` pre-existing warnings in unrelated task screens)
- **Mobile Jest (`npx jest`)**: **PASSED** (`6` suites, `33` tests passed — covers all `15` test cases in [persistentLogin.test.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/__tests__/persistentLogin.test.ts))
- **Backend TypeScript (`npm run typecheck`)**: **PASSED** (`0` errors)
- **Backend Jest (`npm test`)**: **PASSED** (`12` suites, `52` tests passed against live PostgreSQL `taskflow_test`)
- **Android Debug Build (`gradlew.bat assembleDebug`)**: **PASSED** (`BUILD SUCCESSFUL in 1m 25s`; `react-native-keychain` module compiled and packaged cleanly; `android:allowBackup="false"` verified in [AndroidManifest.xml](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/android/app/src/main/AndroidManifest.xml))

### iOS Verification & Remaining Limitations
- **iOS Configuration Inspected**: [Podfile](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/ios/Podfile) uses `use_native_modules!` autolinking for `react-native-keychain`, and [tokenStorage.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/services/tokenStorage.ts) passes `Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY`.
- **No macOS/Xcode Build**: Because this environment runs on Windows, an iOS binary (`xcodebuild`) and physical iOS Keychain runtime could **not** be built or executed here.
- **Physical Device Cold-Reboot Test**: Android Keystore survival across physical phone reboot and app swipe-kill was verified via unit/mock storage simulation and debug build compilation, not on physical hardware in this turn.
