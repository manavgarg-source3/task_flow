# TaskFlow — Phase 3.7: Mobile–Backend Integration Plan

## 1. Architecture & State Split
- **Server State (`@tanstack/react-query`)**: All backend-fetched entities (dashboard stats, employees, tasks, submissions, activity, notifications, notification preferences). Queries invalidate on mutations.
- **Client State (`Redux Toolkit`)**:
  - `authSlice`: `isHydrated`, `isAuthenticated`, `user` (`id`, `email`, `fullName`, `role`, `jobTitle`, `mustChangePassword`). Access token is held **in memory only** (`tokenStorage.ts`), never in Redux or AsyncStorage.
  - `workspaceSlice`: UI-only filters/search/local view state (no mock data in production flows).
- **Secure Token Storage**: `react-native-keychain` (Android Keystore / iOS Keychain) for `refreshToken`.

## 2. API Client & Auth Flow
- Centralized `apiClient` (`mobile/src/services/apiClient.ts`) with configurable `API_BASE_URL` (default `http://10.0.2.2:4000/api/v1` in `__DEV__`, HTTPS-only in production).
- Request interceptor attaches `Authorization: Bearer <accessToken>` from in-memory store.
- Response interceptor normalizes backend errors (`{ status, code, message, details }`) and handles `401` with a **single shared refresh promise** (`POST /auth/refresh`) + refresh-token rotation + retry. On refresh failure, clears Keychain + in-memory token + Redux auth state.
- Mandatory password change (`user.mustChangePassword === true`) routes authenticated users to `ChangePasswordScreen` until `POST /auth/change-password` succeeds.

## 3. Endpoint Mapping
- **Auth (`/auth`)**: `POST /login`, `POST /refresh`, `POST /logout`, `POST /logout-all`, `POST /change-password`, `POST /forgot-password`, `POST /reset-password`, `GET /me`, `POST /accept-invitation`.
- **Admin (`/admin`)**:
  - Employees: `GET /admin/employees`, `POST /admin/employees`, `GET /admin/employees/:id`, `PATCH /admin/employees/:id`, `PATCH /admin/employees/:id/activate`, `PATCH /admin/employees/:id/deactivate`, `GET /admin/employees/:id/performance`.
  - Tasks & Submissions: `GET /admin/dashboard`, `GET /admin/tasks`, `POST /admin/tasks`, `GET /admin/tasks/:id`, `PATCH /admin/tasks/:id`, `PATCH /admin/tasks/:id/deadline`, `PATCH /admin/tasks/:id/reassign`, `POST /admin/tasks/:id/cancel`, `POST /admin/tasks/:id/approve`, `POST /admin/tasks/:id/reject`, `GET /admin/activity`.
- **Employee (`/employee`)**:
  - `GET /employee/dashboard`, `GET /employee/tasks`, `GET /employee/tasks/:id`, `POST /employee/tasks/:id/start`, `POST /employee/tasks/:id/progress`, `POST /employee/tasks/:id/submit`, `GET /employee/submissions`.
- **Notifications & Devices**:
  - `GET /notifications`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`
  - `GET /settings/notifications`, `PATCH /settings/notifications`
  - `POST /devices/token`, `DELETE /devices/token`

## 4. FCM & Notification Navigation
- `@react-native-firebase/app` + `@react-native-firebase/messaging` (client-side `google-services.json` only; no Admin SDK credentials).
- Request notification permission gracefully on Android 13+ / iOS; app remains fully usable if denied.
- Register FCM token after authenticated login (`POST /devices/token`), handle `onTokenRefresh`, and delete token on logout (`DELETE /devices/token`).
- Handle foreground/background/quit notification taps to navigate to `TaskDetails` or `SubmissionReview`.
