# TaskFlow Backend (Phase 3.4 — Foundation + Auth & RBAC)

Node.js + TypeScript + Express + PostgreSQL + Prisma backend for **TaskFlow**.

## Setup

1. Copy `.env.example` to `.env` and set `DATABASE_URL`, `JWT_ACCESS_SECRET`, etc.
2. Generate Prisma Client: `npm run prisma:generate`
3. Apply migrations: `npm run prisma:migrate:dev`
4. Start dev server: `npm run dev`

## Initial Admin Provisioning (CLI Seed)

There is **no public Admin registration**. Provision the initial Admin using the idempotent CLI script:

- **Development**:
  ```bash
  SEED_ADMIN_EMAIL=admin@company.com SEED_ADMIN_PASSWORD="StrongPassword1" SEED_ADMIN_NAME="Elena Rostova" npm run seed:admin
  ```
- **Staging / Production (Render)**:
  Set `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, and `SEED_ADMIN_NAME` temporarily in Render Environment or a one-off Render Shell session, run `npm run seed:admin`, then remove `SEED_ADMIN_PASSWORD` from the environment.
- Re-running `npm run seed:admin` is idempotent: it will **not** create duplicate Admin accounts and will **not** reset an existing Admin's password.

## Auth & Session Endpoints (`/api/v1`)

- `POST /api/v1/auth/login` — Email/password login (`15m` JWT access token + `30d` rotating refresh token).
- `POST /api/v1/auth/refresh` — Atomic refresh-token rotation with reuse detection.
- `POST /api/v1/auth/logout` — Revoke current refresh token.
- `POST /api/v1/auth/logout-all` — Revoke all active sessions for current user.
- `GET /api/v1/auth/me` — Current authenticated user profile.
- `POST /api/v1/auth/change-password` — Mandatory first-login password setup / password change (revokes active sessions).
- `GET /api/v1/auth/sessions` — List active sessions for current user.
- `DELETE /api/v1/auth/sessions/:sessionId` — Revoke a specific session.

## Mobile Integration Contract (Reference for Phase 3.7)

1. **Login**: `POST /auth/login` → store `accessToken` in memory (Redux) and `refreshToken` in `react-native-keychain`. Never store `accessToken` in persistent Redux/AsyncStorage.
2. **First-Login Setup**: If `user.mustChangePassword === true` (or API returns `403 PASSWORD_CHANGE_REQUIRED`), route Employee to `ChangePassword` and call `POST /auth/change-password`, then prompt fresh login.
3. **Token Refresh**: On `401 TOKEN_EXPIRED`, call `POST /auth/refresh` via a single-flight interceptor and update both tokens. On `401` reuse/invalid or `403 ACCOUNT_DEACTIVATED`, clear Keychain/Redux and route to `Login`.
4. **Logout**: Call `POST /auth/logout` with `{ refreshToken }`, then clear Keychain and Redux.

## Verification

- `npm run typecheck`
- `npm run lint`
- `npm test`
- `npm run prisma:validate`
