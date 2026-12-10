# 01 — Product Overview

## 1. What TaskFlow Is

**TaskFlow** is an internal organizational task execution, accountability, real-time communication, and personal productivity mobile platform built for **CAD — Computer Application Division**. It combines:

- **Organization Task Operations**: Admin-to-Employee task assignment (single or multi-employee with optional `LEAD` / `MEMBER`), strict state transitions, immutable versioned link submissions, approval/revision cycles, and append-only audit logs.
- **Unified Communication (Phases 1–4)**: Canonical `1:1` Direct Conversations (`ADMIN <-> EMPLOYEE`) and Task-linked Discussions (`TASK`) with real-time Socket.IO delivery, receipts (`SENT`/`DELIVERED`/`READ`), typing, presence, replies, 15-minute edits, soft delete, emoji reactions, `pg_trgm` search, system task events, and FCM push alerts.
- **Live Team Availability & Office Buzzer**: Declared work availability (`UNCONFIRMED`, `AVAILABLE`, `ON_BREAK`) tracked separately from Socket.IO chat presence, plus urgent Admin-to-Employee "Office Buzzer" alerts with custom audio.
- **Personal Productivity & Analytics**: Strictly owner-private personal tasks, custom categories, DST/timezone-aware recurrence rules, on-device + worker fallback reminders, interactive SVG analytics charts, CSV exports, and automated monthly report emails.

---

## 2. Problems It Solves

1. **Fragmented Task Handoffs**: Replaces ad-hoc WhatsApp/email task tracking with structured deadlines, instructions, reference links, and verifiable submission versions (`v1`, `v2`, ...).
2. **Accountability Without Surveillance**: Separates organization task execution and declared break status from private employee personal tasks (`PersonalTask` is strictly isolated from Admins).
3. **Real-Time Floor Coordination**: Gives Admin instant visibility into team workload, break sessions, urgent cabin calls (`BuzzerCall`), and task-specific discussions alongside system-generated audit events.

---

## 3. Organization Structure & User Roles

| Aspect | Current Implementation | Source Reference |
|---|---|---|
| **Tenancy / Org Model** | `User.organizationId` UUID defaults to `'00000000-0000-0000-0000-000000000001'` (`backend/prisma/schema.prisma`). No `Organization` table exists yet; designed primarily as a single-organization deployment with partial `organizationId` scoping. | [`backend/prisma/schema.prisma`](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/prisma/schema.prisma) |
| **Role: `ADMIN`** | Organization manager/lead (`UserRole.ADMIN`). Provisions Employees, assigns/reassigns/cancels tasks, reviews submissions, monitors availability/analytics, sends Office Buzzers, initiates Direct Chats and Task Discussions, and manages own Personal Productivity. | [`backend/src/modules/employees/`](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/employees), [`backend/src/modules/tasks/`](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/tasks) |
| **Role: `EMPLOYEE`** | Division team member (`UserRole.EMPLOYEE`). Receives tasks, starts work, updates progress, submits work links, declares work availability/breaks, acknowledges Office Buzzers, participates in authorized Task Discussions & Admin DMs, and manages private Personal Productivity. | [`mobile/src/features/dashboard/screens/EmployeeDashboardScreen.tsx`](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/dashboard/screens/EmployeeDashboardScreen.tsx) |
| **Other Roles** | None implemented. | [`backend/prisma/schema.prisma`](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/prisma/schema.prisma) |

---

## 4. Provisioning & Account Lifecycle

- **Public Registration**: **Does not exist.** There is no public signup screen or open registration endpoint.
- **Initial Admin Provisioning**: Created via CLI script [`backend/scripts/seed-admin.ts`](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/seed-admin.ts) calling [`provisionInitialAdmin`](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/auth/seedAdmin.ts) (`SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME`).
- **Employee Provisioning**: Created exclusively by an authenticated `ADMIN` via `POST /api/v1/admin/employees` ([`AddEmployeeScreen.tsx`](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/employees/screens/AddEmployeeScreen.tsx), [`employees.service.ts`](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/employees/employees.service.ts)):
  - Admin supplies `fullName`, `email`, `jobTitle`, and temporary `initialPassword`.
  - Backend hashes password with **Argon2id**, creates `User` (`role: 'EMPLOYEE'`, `mustChangePassword: true`), initializes `NotificationPreference` and `EmployeeAvailability`, and enqueues an invitation email (`NotificationOutbox`, `RESEND`).
  - On first mobile login, `RootNavigator.tsx` detects `mustChangePassword === true` and gates the user inside [`ChangePasswordScreen.tsx`](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/auth/screens/ChangePasswordScreen.tsx) until they set a new password (`POST /api/v1/auth/change-password`). All organization APIs reject with `403 PASSWORD_CHANGE_REQUIRED` via `requirePasswordChanged` until completed.

---

## 5. Intended Organizational Usage

1. **Daily Operations**: Admins create tasks with reference links and deadlines, track `Needs Review` / `Overdue` cards and live `Team Availability`, approve or reject deliverables, and message employees directly or in task threads.
2. **Employee Execution**: Employees confirm availability (`Mark Available`) at start of day, work through `Today` / `Upcoming` tasks, log progress, submit deliverable URLs, use `Take a Break` / `Back to Work`, respond to Office Buzzers, and track private goals in `My Productivity`.
3. **CAD Branding**: Surfaced across `SplashScreen.tsx`, `LoginScreen.tsx`, `AdminDashboardScreen.tsx`, `EmployeeDashboardScreen.tsx`, `ProfileScreen.tsx`, and `SettingsScreen.tsx` as **CAD · Computer Application Division**.
