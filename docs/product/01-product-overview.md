# 01 — Product Overview

## 1. Executive Summary

**TaskFlow** is a focused, mobile-first task management and work-accountability platform for Android and iOS. Designed around a clear operational hierarchy, TaskFlow enables an **Admin** (manager, team lead, or operations owner) to assign structured work to **Employees**, monitor execution in real time, review submitted deliverables, and maintain an auditable record of progress and approvals.

Unlike bloated enterprise project-management suites or generic to-do apps, TaskFlow is purpose-built for **directed execution**:
- **One unified mobile application** serving both **Admin** and **Employee** roles through role-scoped navigation, interfaces, and permissions.
- **No separate web dashboard or public self-registration** — onboarding is Admin-controlled to ensure organizational security and immediate readiness.
- **Warm Minimal editorial UX** — a calm, human-centered interface that replaces noisy SaaS clutter with clear typography, restrained warm neutrals, and purposeful hierarchy.

---

## 2. Problem Statement

Operational teams, agencies, field-adjacent staff, and small-to-mid-sized organizations frequently struggle with task delegation over chat apps (WhatsApp, Slack) or fragmented spreadsheets:
1. **Lost Context**: Instructions, deadlines, and reference files get buried in chat threads.
2. **Opaque Progress**: Managers cannot tell whether a task hasn't been started, is actively in progress, or is silently stalled until the deadline passes.
3. **Unstructured Submissions**: Completed work arrives without formal review, revision tracking, or an approval trail.
4. **Notification Fatigue vs. Missed Deadlines**: Generic tools either spam users or fail to escalate overdue work appropriately.

TaskFlow solves this by enforcing a **clear, auditable task lifecycle** (`NOT_STARTED` → `IN_PROGRESS` → `SUBMITTED` → `APPROVED` / `REJECTED`) inside a calm, distraction-free mobile experience.

---

## 3. Product Vision & Principles

### Vision
To make mobile task delegation, execution, and review feel effortless, accountable, and genuinely pleasant to use every day.

### Core Product Principles
1. **Clarity Over Complexity**: Every screen answers one primary question—what needs attention now, what is due next, or what requires review.
2. **Role-Tailored Experience**: Admins see team throughput, bottlenecks, and pending reviews; Employees see personal priorities, clear instructions, and submission feedback.
3. **Accountability Without Friction**: Starting a task, posting a progress remark, submitting deliverable links, and approving/rejecting work require minimal taps.
4. **Warm Minimalism**: Visual restraint reduces cognitive load. Color is reserved for semantic meaning (status, priority, primary actions), never decoration.
5. **Single Source of Truth**: Every status change, deadline adjustment, reassignment, remark, and review decision is recorded in an immutable task activity history.

---

## 4. Target Users & Roles

| Role | Primary Responsibility | Access Model |
| :--- | :--- | :--- |
| **Admin** | Creates and manages employee accounts; creates, assigns, edits, reassigns, and cancels tasks; monitors progress; reviews, approves, or rejects submissions. | Full organizational visibility across all employees and tasks within the workspace. |
| **Employee** | Logs in with Admin-provisioned credentials; views assigned tasks; starts work; posts progress updates and remarks; submits deliverable URLs and completion notes; revises rejected work. | Strictly scoped to tasks assigned to their own account and their own profile/notifications. |

---

## 5. Planned Technology Direction (Reference Only)

> **Note**: Phase 1 covers product architecture and UI/UX specifications only. No packages, code, or infrastructure are implemented in this phase.

| Layer | Planned Technology | Purpose |
| :--- | :--- | :--- |
| **Mobile Client** | React Native CLI + TypeScript | Native-feeling Android and iOS single codebase. |
| **Navigation** | React Navigation | Role-based bottom tabs + native stack transitions. |
| **State Management** | Redux Toolkit + React Query | Auth/session/UI state (RTK) + server cache, optimistic updates, and background refetch (React Query). |
| **Backend API** | Node.js + Express.js | RESTful API with role-based access control (RBAC) middleware. |
| **Database & ORM** | PostgreSQL + Prisma ORM | Relational data integrity and type-safe queries. |
| **Authentication** | JWT (Access + Refresh tokens) | Secure stateless auth with session revocation support. |
| **Push Notifications** | Firebase Cloud Messaging (FCM) | Real-time mobile push alerts for Android and iOS. |
| **Email Service** | Transactional Email Service | Credential delivery, password reset, and critical alerts. |
| **External Links** | Validated HTTPS URLs | Tasks and submissions use external URLs (Google Drive, GitHub, Figma, Docs, websites) with zero file-storage infrastructure in MVP. |

---

## 6. Key Assumptions

To keep Phase 1 grounded and unambiguous, the following baseline assumptions are recorded (and surfaced for confirmation in `12-mvp-scope-and-future-roadmap.md`):
- **Single-Tenant / Single-Organization MVP**: The MVP assumes one organization per deployment (or one Admin-managed workspace), with one or more Admin accounts and multiple Employee accounts.
- **Single Assignee per Task**: Each task is assigned to exactly one Employee at a time (reassignment transfers ownership to another Employee).
- **Admin Account Provisioning**: Initial Admin account is seeded during system setup; Admins create Employee accounts (no public sign-up).
- **Mandatory English UI**: MVP targets English (LTR) with locale-aware date/time formatting.
- **Online-First with Graceful Resilience**: Core mutations (task creation, submission, approval) require connectivity; offline status/draft handling is queued or clearly communicated per `10-edge-cases.md`.
