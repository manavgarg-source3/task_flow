# 05 — Authentication & Authorization Architecture

## 1. Authentication Flow

TaskFlow uses **email/password authentication** with **short-lived JWT Access Tokens** and **rotating Refresh Tokens**. Public self-registration does not exist.

### Token Lifecycle
- **Access Token**: Signed JWT (`HS256` or `RS256`), **15-minute TTL**. Contains `{ sub: userId, role: 'ADMIN' | 'EMPLOYEE', iat, exp }`. Stored strictly in **application memory** (`inMemoryAccessToken`) and never persisted to disk, AsyncStorage, or Redux state.
- **Refresh Token**: Cryptographically random opaque token, **30-day TTL**. Stored client-side via `react-native-keychain` (Android Keystore AES-GCM / iOS Keychain `WHEN_UNLOCKED_THIS_DEVICE_ONLY`) when **Remember Me** is enabled, and server-side as a **SHA-256 hash** in `RefreshToken`. When **Remember Me** is disabled, the refresh token is kept in memory only for the current app session and any prior Keychain entry is cleared.
- **Rotation & Single-Flight Concurrency**: Every `POST /auth/refresh` revokes the used `RefreshToken` (`revokedAt = now()`) and issues a fresh `(accessToken, refreshToken)` pair. On mobile, both cold-start session restoration (`restoreSession`) and Axios `401` interceptor retries share a single-flight lock (`runWithSingleFlightRefresh`) so concurrent 401 responses never trigger duplicate refresh calls or false reuse detection. Reusing an already-revoked refresh token revokes all active tokens for that user.
- **Startup Session Restoration**: `SplashScreen` remains mounted until `restoreSession()` finishes checking Keychain, rotating the refresh token via `/auth/refresh`, and fetching `/auth/me` (checking `isActive`, `role`, and `mustChangePassword`) — preventing login screen flicker.
- **Logout & Revocation**: `logout()` revokes the active refresh token via `POST /auth/logout` and clears Keychain, in-memory tokens, TanStack Query cache (`queryClient.clear()`), and registered FCM device tokens (clearing local state even when offline). `logoutAll()` revokes all sessions across all devices via `POST /auth/logout-all`.

```mermaid
sequenceDiagram
    participant App as Mobile App
    participant API as Express API
    participant DB as PostgreSQL

    App->>API: POST /auth/login (email, password)
    API->>DB: Lookup User by email + verify Argon2id hash
    DB-->>API: User (isActive=true, role=EMPLOYEE)
    API->>DB: Insert RefreshToken (hashed)
    API-->>App: 200 { accessToken (15m), refreshToken (30d), user }

    Note over App,API: 15 minutes later -> Access Token expires
    App->>API: GET /employee/tasks (expired token)
    API-->>App: 401 TOKEN_EXPIRED
    App->>API: POST /auth/refresh (refreshToken)
    API->>DB: Verify hash, not revoked, user.isActive=true
    API->>DB: Revoke old token + insert new RefreshToken
    API-->>App: 200 { accessToken, refreshToken }
```

---

## 2. Password Security & Onboarding

1. **Hashing**: Passwords are hashed using **Argon2id** (or `bcrypt` with cost factor 12) before persistence. Plaintext passwords are never logged or stored.
2. **Admin-Created Credentials**:
   - Admin creates an Employee (`POST /admin/employees`) with either an auto-generated secure temporary password (12+ chars) or an Admin-specified temporary password.
   - `mustChangePassword` defaults to `true`.
   - When `mustChangePassword === true`, the API blocks operational endpoints with `403 PASSWORD_CHANGE_REQUIRED` until `POST /auth/change-password` succeeds.
3. **Forgot & Reset Password**:
   - `POST /auth/forgot-password` generates a 6-digit numeric OTP (hashed in `PasswordResetToken`, 15-minute TTL, max 5 verification attempts) and dispatches it via **Resend**.
   - `POST /auth/reset-password` validates the OTP, updates `passwordHash`, and revokes **all** `RefreshToken` rows for the user.

---

## 2.5 Initial Admin Provisioning (CLI Seed Script)

- **No Public Admin Registration**: There is no API endpoint or mobile screen to self-register an Admin.
- **Secure CLI Seed Script** (`scripts/seed-admin.ts`):
  - Reads `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, and `SEED_ADMIN_NAME` from environment variables (never hardcoded in source control).
  - Fails fast if required environment variables are missing or password does not meet minimum strength.
  - Hashes `SEED_ADMIN_PASSWORD` with **Argon2id**.
  - **Idempotent & Duplicate-Safe**: Checks for an existing user by normalized `email` (or existing `ADMIN` account) and performs an idempotent no-op or safe metadata update without creating duplicate Admin accounts.
  - Sets `role = 'ADMIN'`, `isActive = true`, `mustChangePassword = false` (or configurable).

---

## 3. Server-Side Role-Based Access Control (RBAC)

**Golden Rule**: **Never trust a `role` or `userId` supplied by the mobile client** in request bodies, query params, or headers.

### Middleware Enforcement Chain
1. `authenticateJwt`: Verifies JWT signature & expiration, then queries `User` (or short-TTL cache invalidated on deactivation/role change) to confirm `user.isActive === true`. Attaches `req.auth = { userId, role, mustChangePassword, organizationId }` from the database/verified token.
2. `requirePasswordChanged`: Rejects requests to operational routes if `req.auth.mustChangePassword === true`.
3. `requireRole('ADMIN' | 'EMPLOYEE')`: Enforces route-group access (`403 FORBIDDEN` on mismatch).
4. **Resource Ownership Guard (IDOR Prevention)**:
   - On all `/employee/tasks/:id*` routes, the service queries `WHERE id = :taskId AND assigneeId = :reqAuthUserId`. If no row matches, returns `404 NOT_FOUND` (preventing task ID enumeration across employees).
   - Admin routes (`/admin/*`) are strictly gated to `req.auth.role === 'ADMIN'`.
   - **Personal Productivity Strict Owner Isolation**: On all `/personal-tasks*` routes, ownership is enforced strictly as `record.ownerId === req.auth.userId`. Organization RBAC (`ADMIN` role) grants **zero** access to another user's `PersonalTask`, `PersonalTaskCategory`, or `PersonalTaskActivity`.
   - **Employee Availability & Socket.IO Authorization**: `/availability/me*` routes require `EMPLOYEE` role and derive `userId` from verified JWT; `/admin/availability*` routes are strictly read-only, gated to `ADMIN`, and filtered by `req.auth.organizationId`. Socket.IO handshakes verify Bearer JWT + DB `isActive` + `!mustChangePassword` and assign `user:${userId}` and (for Admins only) `org:${organizationId}:admins` server-side.
   - **Communication & Chat Authorization (Phases 1–3)**: Every `/conversations*`, `/tasks/:taskId/conversation`, and Socket.IO `chat:*` event derives identity solely from verified JWT + DB active check (`auth.userId`, `auth.organizationId`, `auth.role`). Direct conversations require `ADMIN ↔ EMPLOYEE` in the same `organizationId`. Conversation reads, searches (`GET /conversations/search`), message sends/replies, edits (original sender within 15m), soft-deletes (original sender), reactions, delivery/read ACKs, typing events, and `chat:conversation:join` verify same `organizationId`, active `ConversationParticipant`, and (for `TASK`) current task creator/assignee authorization. Reassignment/removal revokes `ConversationParticipant.isActive`, evicts active sockets from `conversation:{conversationId}`, emits `chat:sync:required`, and causes outbox push suppression. Chat presence updates emit only to verified co-participants.
