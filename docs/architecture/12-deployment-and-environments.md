# 12 — Deployment & Environments Architecture (Render)

## 1. Hosting Strategy: Render (Portable Architecture)

**Selected Initial MVP Hosting Target**: **Render** (`render.com`).  
**Portability**: The backend uses standard **Node.js + Express + Prisma + PostgreSQL** (containerizable via a standard `Dockerfile`) with zero Render-proprietary runtime dependencies, ensuring clean future migration to **AWS (ECS + RDS)** if enterprise scale or compliance requires it.

---

## 2. Environment Topology (Staging & Production Separation)

| Environment | Purpose | Render Services & Isolation |
| :--- | :--- | :--- |
| **Development** | Local API + local Docker PostgreSQL + React Native Metro bundler. | Local `.env.development`; optional `ALLOW_LOCALHOST_HTTP_LINKS=true` for local testing. |
| **Staging** | Pre-release QA, internal TestFlight (iOS) & Play Internal Testing (Android). | Separate Render Environment / Blueprint: Staging Web Service + Staging Background Worker + Staging Managed PostgreSQL + Staging Firebase + Resend test/staging domain. |
| **Production** | Live organization deployment. | Isolated Render Production Services: Production Web Service (auto-HTTPS) + Production Background Worker + Production Managed PostgreSQL + Production Firebase + Verified Resend domain. |

---

## 3. Render Infrastructure Components

1. **Backend API (Render Web Service)**:
   - Runs Node.js (LTS) Express API behind Render's managed **HTTPS/TLS 1.2+ termination** (custom domain e.g., `api.taskflow.app` with automatic SSL).
   - **Pre-Deploy Command**: `npx prisma migrate deploy` runs before the new container receives traffic.
   - **Health Check**: `GET /health` verifies process liveness and PostgreSQL connectivity (`SELECT 1`) for zero-downtime rolling deploys.
2. **Background Worker (Render Background Worker)**:
   - Runs the **Transactional Outbox Processor** (`OUTBOX_POLL_INTERVAL_MS`, default `5s` for FCM & Resend dispatch), the **15-minute Organization Deadline Cron** (`DEADLINE_APPROACHING` and `DEADLINE_MISSED`), the **Personal Recurrence & Reminder Loops** (`PERSONAL_RECURRENCE_CRON_INTERVAL_MS`, `PERSONAL_REMINDER_POLL_INTERVAL_MS`), and the **Monthly Report Cron** (`MONTHLY_REPORT_CRON_INTERVAL_MS`, `MONTHLY_REPORT_SEND_DAY`, `MONTHLY_REPORT_SEND_HOUR_UTC`).
3. **Database (Render Managed PostgreSQL 15+)**:
   - Private internal networking between Render Web Service, Background Worker, and PostgreSQL.
   - **Backups**: Render Managed PostgreSQL automated **daily physical backups** + **Point-in-Time Recovery (PITR)** on Production, supplemented by pre-migration logical `pg_dump` snapshots before major schema changes.

---

## 4. Initial Admin Provisioning (CLI Seed Script)

- Executed manually or as a one-off Render Shell / CI job during initial environment setup:
  `npx tsx scripts/seed-admin.ts`
- **Security Guarantees**:
  - Reads `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, and `SEED_ADMIN_NAME` from environment variables (never hardcoded).
  - Hashes password with **Argon2id**.
  - Idempotent: checks existing Admin/email and skips or safely updates without creating duplicate Admin accounts.

---

## 5. Mobile Release Pipeline

- **iOS**: Fastlane / Xcode Cloud builds signed `.ipa` → TestFlight (Staging/Prod) → App Store.
- **Android**: Gradle release builds signed `.aab` (Play App Signing) → Internal Testing → Google Play Store.
- **Build Flavors**: Separate `staging` and `production` API base URLs and Firebase config files (`GoogleService-Info.plist` / `google-services.json`).

---

## 6. Environment Variables Reference

```env
NODE_ENV=production
PORT=4000
DATABASE_URL=postgresql://...

# Auth & Tokens
JWT_ACCESS_SECRET=...
JWT_REFRESH_SECRET=...
ACCESS_TOKEN_TTL=15m
REFRESH_TOKEN_TTL_DAYS=30

# URL Security Policy (must be false/omitted in staging & production)
ALLOW_LOCALHOST_HTTP_LINKS=false

# Push (FCM)
FIREBASE_PROJECT_ID=...
FIREBASE_CLIENT_EMAIL=...
FIREBASE_PRIVATE_KEY=...

# Email (Resend)
RESEND_API_KEY=re_...
EMAIL_FROM_ADDRESS=TaskFlow <noreply@mail.taskflow.app>

# One-off CLI Admin Seed (remove or rotate after initial provisioning)
SEED_ADMIN_EMAIL=admin@company.com
SEED_ADMIN_PASSWORD=...
SEED_ADMIN_NAME=System Admin
```

---

## 7. Resolved Phase 2.1 Decisions

All previously open Phase 2 architectural decisions are now finalized:
1. **URL Scheme Policy**: Production enforces **HTTPS only**; `http://localhost` is allowed only in `development` via explicit `ALLOW_LOCALHOST_HTTP_LINKS=true`.
2. **Email Provider**: **Resend** selected with verified sending domain (SPF/DKIM/DMARC), Sending-only API key, and Outbox-backed retries.
3. **Hosting Target**: **Render** selected for initial MVP (Web Service + Background Worker + Managed PostgreSQL), portable to AWS.
4. **Admin Provisioning**: Secure, idempotent **CLI seed script** using Argon2id and environment variables.
5. **Notification Reliability**: **Transactional Outbox Pattern** (`NotificationOutbox`) guarantees zero lost FCM/Resend events across restarts.
