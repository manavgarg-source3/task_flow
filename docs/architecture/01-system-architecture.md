# 01 — System Architecture

## 1. Architectural Overview

**TaskFlow** is a single-organization mobile task management platform built with a **React Native CLI (TypeScript)** client for Android and iOS, backed by a **Node.js + Express.js** REST API, **PostgreSQL** via **Prisma ORM**, **Firebase Cloud Messaging (FCM)** for push notifications, and a **Transactional Email** provider.

In alignment with Phase 1.1:
- **Zero file-storage infrastructure** in MVP (no AWS S3, Cloudinary, or Firebase Storage). Deliverables and references are handled exclusively through validated external HTTPS URLs.
- **Single-tenant / single-organization** deployment model with two roles: `ADMIN` and `EMPLOYEE`.
- **Server-authoritative state & RBAC**: Every role check, ownership check, status transition, and submission versioning rule is enforced on the backend.

---

## 2. High-Level Component Diagram

```mermaid
flowchart TB
    subgraph Client["Mobile Client (Android & iOS)"]
        RN["React Native CLI + TypeScript"]
        Nav["React Navigation (Role-Gated)"]
        RTK["Redux Toolkit (Auth / UI State)"]
        RQ["React Query (Server Cache & Mutations)"]
        RN --> Nav
        RN --> RTK
        RN --> RQ
    end

    subgraph Backend["Backend Services (Node.js + Express)"]
        API["REST API Gateway (/api/v1)"]
        AuthMW["JWT & RBAC Middleware"]
        Lifecycle["Task Lifecycle Engine"]
        SubSvc["Versioned Submission & URL Validator"]
        NotifSvc["Outbox Enqueuer (In-Tx)"]
        Worker["Outbox & Cron Worker (FCM + Resend)"]
        AuditSvc["Immutable Activity Logger"]

        API --> AuthMW
        AuthMW --> Lifecycle
        AuthMW --> SubSvc
        Lifecycle --> AuditSvc
        SubSvc --> AuditSvc
        Lifecycle --> NotifSvc
        SubSvc --> NotifSvc
    end

    subgraph Data["Data & External Services (Render + Managed)"]
        PG[("PostgreSQL (Prisma ORM)")]
        FCM["Firebase Cloud Messaging (Push)"]
        Email["Resend (Transactional Email)"]
    end

    RQ <-->|"HTTPS / JSON (TLS 1.2+)"| API
    API <--> PG
    Worker <--> PG
    Worker --> FCM
    Worker --> Email
    FCM -.->|"Push + Deep Link"| RN
```

---

## 3. Core Architectural Principles

1. **Thin Client, Authoritative Server**: The mobile app never dictates its own `role`, `userId`, or `status` transitions. The API extracts `userId` and `role` exclusively from the verified JWT and validates every transition against the database state.
2. **Transactional Integrity & Outbox**: Critical operations (e.g., submitting work, approving/rejecting, reassigning a task, cancelling a task) execute inside PostgreSQL transactions (`prisma.$transaction`) so the Task status, Submission version, Activity log, In-App Notification, and `NotificationOutbox` events are committed atomically—guaranteeing zero lost notifications across server restarts.
3. **Immutable Audit & Submission History**: `TaskActivity` and `TaskSubmission` rows are append-only. Resubmissions create `version = N + 1` rather than overwriting previous URLs, remarks, or Admin feedback.
4. **Calculated Overdue State**: `Overdue` is never persisted as a status enum. Both SQL queries and API DTOs compute `isOverdue = (now > submissionDeadline) && status IN ('NOT_STARTED', 'IN_PROGRESS', 'REJECTED')`.
5. **Idempotent Mutations**: Task creation and submission endpoints accept a client-generated `clientRequestId` (idempotency key) to prevent duplicate tasks or duplicate submission versions on flaky mobile networks.

---

## 4. Planned Technology Stack

| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| **Mobile App** | React Native CLI + TypeScript | Full native control for iOS/Android, deep linking, and Warm Minimal custom UI. |
| **Navigation** | React Navigation v6+ | Role-gated tab + native stack navigators. |
| **State Management** | Redux Toolkit + TanStack React Query | Clean separation: RTK for session/UI preferences; React Query for server cache, pagination, and pull-to-refresh. |
| **Backend** | Node.js (LTS) + Express.js + Socket.IO + TypeScript | REST API + single authenticated Socket.IO server on the shared HTTP server for real-time employee availability and presence updates. |
| **Database** | PostgreSQL 15+ | ACID transactions, partial indexes, enum types, and relational integrity. |
| **ORM** | Prisma ORM | Type-safe queries, declarative schema, and reproducible migrations. |
| **Push** | Firebase Cloud Messaging (FCM) | Cross-platform push delivery for Android and iOS. |
| **Email** | Resend | Transactional email provider for credentials, password reset OTPs, and critical task alerts. |
| **Hosting** | Render (Portable Docker/Node) | Initial MVP hosting for API, background worker, and Managed PostgreSQL; portable for future AWS migration. |

---

## 5. Recorded Architectural Assumptions

1. **Organization Scoping**: `User.organizationId` (`@default("00000000-0000-0000-0000-000000000001")`) isolates organization-level Admin monitoring, rooms (`org:${organizationId}:admins`), and employee management by authenticated database organization membership.
2. **Timezone Handling**: All timestamps are stored in **UTC** (`timestamptz`) in PostgreSQL and transmitted as ISO-8601 UTC strings (`2026-11-28T18:00:00.000Z`). The mobile client formats dates/times in the user's local device timezone.
3. **Background Jobs**: Scheduled deadline-approaching (`24h` / `2h` before deadline) and deadline-missed jobs run via a lightweight cron worker (e.g., `node-cron` in single-instance MVP or a dedicated worker process in multi-instance production) with database-level deduplication flags.
4. **Unified Communication & Chat Architecture (Phases 1–4)**: Direct (`ADMIN ↔ EMPLOYEE`) messaging and organization task discussions (`TASK`) share one PostgreSQL conversation/message schema (`Conversation`, `ConversationParticipant`, `Message`, `MessageReceipt`, `ChatPresence`, `MessageEditHistory`, `MessageReaction`) exposed under `/api/v1` and paired with authenticated Socket.IO real-time transport (`chat:message:new`, `chat:message:edited`, `chat:message:deleted`, `chat:message:reaction_updated`, `chat:message:delivery_updated`, `chat:message:read_updated`, `chat:conversation:unread_updated`, `chat:typing:updated`, `chat:presence:updated`, `chat:conversation:updated`, `chat:sync:required`). PostgreSQL remains authoritative: REST `POST /conversations/:conversationId/messages` persists messages, delivery receipts, and FCM `NotificationOutbox` push jobs transactionally before Socket.IO broadcast, supporting same-conversation replies, 15-minute sender edits, soft-delete redaction, emoji reactions, `pg_trgm`-indexed message search, user-controlled chat notification preferences, and native `ChatInbox`, `DirectChat`, `TaskDiscussion`, and `ChatSearch` mobile screens. Transactional task lifecycle changes (`TASK_ASSIGNED`, `TASK_REASSIGNED`, `DEADLINE_CHANGED`, `PRIORITY_CHANGED`, `TASK_SUBMITTED`, `TASK_APPROVED`, `TASK_REJECTED`) create immutable `SYSTEM_EVENT` messages inside their parent DB transactions while `PersonalTask` records remain strictly excluded.
