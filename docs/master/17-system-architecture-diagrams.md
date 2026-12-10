# 17. System Architecture Diagrams

All diagrams in this file reflect the **actual implemented** codebase across `backend/` and `mobile/`.

---

## 1. Overall System Architecture

```mermaid
flowchart TB
  subgraph Mobile["Mobile Client (React Native 0.88.1)"]
    UI["Admin & Employee UI (React Navigation v7)"]
    State["Redux authSlice + TanStack Query v5"]
    Net["Axios REST Client + Socket.IO Client"]
    PushClient["FCM Messaging + Notifee + BuzzerSoundModule (Android)"]
    UI --> State --> Net
    PushClient --> UI
  end

  subgraph Server["Node.js API Server (backend/src/server.ts)"]
    Express["Express /api/v1 Routers"]
    SIO["Socket.IO Server (Rooms & Trackers)"]
    Express --> SIO
  end

  subgraph Worker["Background Worker (backend/src/worker.ts)"]
    Outbox["Outbox Poller (5s)"]
    Deadlines["Task Deadline Scheduler (15m)"]
    PersonalRec["Personal Recurrence Worker (1m)"]
    PersonalRem["Personal Reminder Worker (15s)"]
    Monthly["Monthly Report Worker (1h)"]
  end

  PG["PostgreSQL + pg_trgm (Prisma ORM, 31 Models)"]
  FCM["Firebase Cloud Messaging API"]
  Email["Resend API / SMTP Fallback"]

  Net -- "HTTPS REST + JWT" --> Express
  Net -- "WSS Socket.IO + JWT" --> SIO
  Express -- "Prisma TX + Queries" --> PG
  Worker -- "FOR UPDATE SKIP LOCKED & Queries" --> PG
  Outbox -- "firebase-admin" --> FCM
  Outbox -- "resend / nodemailer" --> Email
  FCM -- "Remote Push" --> PushClient
```

---

## 2. Admin Workflow

```mermaid
flowchart TD
  A["Admin Login (JWT + Role GUARD)"] --> B["Overview Tab (AdminDashboard + Live Availability)"]
  B --> C["Employees Tab (Create Employee / Invite / Deactivate / Availability)"]
  B --> D["Tasks Tab (Create / Multi-Assign / Reassign / Edit / Cancel)"]
  D --> E["Task Details & Submission Review"]
  E -- "Approve or Reject Submission" --> F["Task Activity & System Chat Message Emitted"]
  B --> G["Office Buzzer (Call Employee -> Live Ring / Acknowledge)"]
  B --> H["Messages Header Entry -> ChatInbox (Direct & Task Discussions)"]
  B --> I["Profile Tab -> Personal Productivity & Notification Settings"]
```

---

## 3. Employee Workflow

```mermaid
flowchart TD
  A["Employee Login"] --> B{"mustChangePassword?"}
  B -- "Yes" --> C["ForceChangePasswordScreen"]
  B -- "No" --> D["Employee Home Tab (Dashboard & Availability Toggle)"]
  C --> D
  D -- "Take Break / Back to Work" --> E["Availability Update + Admin Push/Socket"]
  D --> F["My Tasks Tab -> Task Details"]
  F -- "Start Task" --> G["IN_PROGRESS + Progress % Update"]
  G -- "Submit External HTTPS Link" --> H["SUBMITTED -> Admin Review"]
  F -- "Open Discussion" --> I["TaskDiscussionScreen"]
  D --> J["Notifications Tab / Messages Header -> DirectChat & Inbox"]
  D --> K["Incoming Office Buzzer -> Full-Screen / Custom Audio Alert + Acknowledge"]
  D --> L["Profile -> Personal Productivity (Tasks, Recurrence, Analytics, Reports)"]
```

---

## 4. Organization Task Lifecycle

```mermaid
stateDiagram-v2
  [*] --> NOT_STARTED: "Admin creates task"
  NOT_STARTED --> IN_PROGRESS: "Employee starts work (or progress > 0)"
  NOT_STARTED --> SUBMITTED: "Direct submission (if allowed)"
  IN_PROGRESS --> SUBMITTED: "Employee submits HTTPS URL + notes"
  SUBMITTED --> APPROVED: "Admin approves submission"
  SUBMITTED --> REJECTED: "Admin rejects with reason"
  REJECTED --> SUBMITTED: "Employee resubmits work"
  NOT_STARTED --> OVERDUE: "Deadline Scheduler / Missing deadline"
  IN_PROGRESS --> OVERDUE: "Deadline Scheduler"
  OVERDUE --> SUBMITTED: "Late submission allowed"
  NOT_STARTED --> CANCELLED: "Admin cancels task"
  IN_PROGRESS --> CANCELLED: "Admin cancels task"
  SUBMITTED --> CANCELLED: "Admin cancels task"
  REJECTED --> CANCELLED: "Admin cancels task"
```

---

## 5. Personal Productivity Workflow

```mermaid
flowchart LR
  Create["Create PersonalTask (Category, Priority, Reminder)"] --> CheckRec{"Recurring Rule?"}
  CheckRec -- "None (Single)" --> Occ0["Create Standalone PersonalTaskOccurrence"]
  CheckRec -- "Daily / Weekly / Monthly / Custom" --> RecWorker["PersonalRecurrenceWorker Materializes 30-Day Horizon"]
  Occ0 --> Rem["PersonalReminder rows + Local Notifee Schedule"]
  RecWorker --> Rem
  Rem --> RemWorker["PersonalReminderWorker -> FCM Reminder"]
  Occ0 -- "Start / Complete / Reopen / Edit" --> Analytics["Personal Analytics & Productivity Score"]
  Analytics --> Monthly["MonthlyReportWorker (1st of Month 08:00 UTC) -> Email Summary"]
```

---

## 6. Employee Availability & Break Workflow

```mermaid
sequenceDiagram
  actor Emp as "Employee App"
  participant API as "Express Availability API"
  participant DB as "PostgreSQL"
  participant Socket as "Socket.IO Server"
  participant Outbox as "Outbox -> FCM Worker"
  actor Admin as "Admin App"

  Emp->>API: "PATCH /availability/me (ON_BREAK, expectedReturnAt)"
  API->>DB: "Update EmployeeAvailability + Create EmployeeBreakSession & Event"
  API->>DB: "Enqueue Admin In-App + FCM Notification (Going on Break)"
  API->>Socket: "Emit employee:availability_updated to Admin/Org"
  API-->>Emp: "200 OK (Updated Status)"
  Socket-->>Admin: "Live Status Pill & Dashboard Refresh"
  Outbox-->>Admin: "FCM Push Alert (Going on Break)"

  Emp->>API: "PATCH /availability/me (AVAILABLE)"
  API->>DB: "Close EmployeeBreakSession + Log Event + Enqueue Back-to-Work Notif"
  API->>Socket: "Emit employee:availability_updated"
  Socket-->>Admin: "Live Status Pill Updated"
  Outbox-->>Admin: "FCM Push Alert (Back to Work)"
```

---

## 7. Real-Time Chat & Task Discussion Architecture

```mermaid
flowchart TD
  Client["Mobile Chat UI (DirectChat / TaskDiscussion)"]
  Opt["Optimistic Message (clientMessageId, status=SENDING)"]
  REST["POST /api/v1/chat/conversations/:id/messages"]
  PG["PostgreSQL (Conversation, Participant, Message, Receipt, Outbox)"]
  Emit["Socket.IO chat:message:new -> room conversation:{id} & user:{id}"]
  Ack["Recipient emits chat:message:delivered / POST read"]
  Worker["Outbox Worker -> FCM Push (if enabled & not muted)"]

  Client --> Opt --> REST --> PG
  PG --> Emit --> Client
  Client --> Ack --> REST
  PG --> Worker
```

---

## 8. Notification & Outbox Architecture

```mermaid
flowchart LR
  Event["Domain TX (Task / Buzzer / Availability / Chat / Invite)"] --> DBNotif["Insert Notification (In-App)"]
  Event --> DBOutbox["Insert NotificationOutbox (PENDING, SHA-256 idempotencyKey)"]
  DBOutbox --> Poller["Worker Poll (5s): FOR UPDATE SKIP LOCKED (batch 25)"]
  Poller --> CheckChan{"OutboxChannel?"}
  CheckChan -- "FCM" --> BuzzerCheck{"Buzzer Expired or Chat Suppressed?"}
  BuzzerCheck -- "Suppress" --> MarkSent["Mark SENT (Suppressed)"]
  BuzzerCheck -- "Send" --> FCM["FcmPushProvider -> Deactivate Invalid Tokens"]
  CheckChan -- "RESEND" --> EmailProv["ResendEmailProvider or SmtpEmailProvider"]
  FCM -- "Transient Err" --> Retry["Exponential Backoff (30s..2h) up to 5 -> DEAD_LETTER"]
  EmailProv -- "Err" --> Retry
```

---

## 9. Authentication & Token Rotation Lifecycle

```mermaid
sequenceDiagram
  actor User as "Mobile Client"
  participant Keychain as "react-native-keychain"
  participant API as "Express /api/v1/auth"
  participant DB as "PostgreSQL (User, RefreshToken)"

  User->>API: "POST /auth/login (email, password, deviceInfo)"
  API->>DB: "Verify Argon2 Hash + Create RefreshToken Hash"
  API-->>User: "accessToken (15m JWT) + refreshToken (30d opaque)"
  User->>Keychain: "Persist tokens + user snapshot"

  Note over User,API: "Access token expires -> API returns 401"
  User->>API: "POST /auth/refresh (Single-Flight Mutex Lock)"
  API->>DB: "Verify Token Hash + Detect Reuse Theft"
  API->>DB: "Revoke Old Token + Issue Rotated RefreshToken"
  API-->>User: "New accessToken + refreshToken"
  User->>Keychain: "Update stored tokens"
```

---

## 10. Current vs Recommended Linux VM Deployment

```mermaid
flowchart TB
  subgraph Current["Current Dev Setup (ecosystem.config.cjs)"]
    WinDev["Windows Host: PM2 -> dist/server.js (4001) + dist/worker.js + cmd.exe ngrok"]
    WinDB["PostgreSQL DB"]
    MobDev["Release APK (build.gradle debug keystore + hardcoded ngrok URL)"]
    MobDev --> WinDev --> WinDB
  end

  subgraph TargetVM["Recommended Single Linux VM Production Setup"]
    ClientApp["Signed Play Store AAB / TestFlight IPA (Production HTTPS Domain)"]
    Nginx["Nginx / Caddy TLS Termination (:443 -> HTTPS + WSS Proxy)"]
    NodeAPI["Single Node Process: server.js (HTTP + Socket.IO)"]
    NodeWork["Single Node Process: worker.js (Outbox + 4 Schedulers)"]
    ProdPG["PostgreSQL 15+ (pg_trgm + Automated Daily pg_dump)"]
    ClientApp --> Nginx --> NodeAPI --> ProdPG
    NodeWork --> ProdPG
  end
```

---

## 11. Prompt 2: Team Task Assignment & Execution Modes Flow

```mermaid
flowchart TD
  Admin["AdminTaskFormScreen -> POST /api/v1/admin/tasks"] --> Target{"Assignment Target?"}
  Target -- "INDIVIDUAL_EMPLOYEE" --> Single["executionMode = SINGLE -> 1 Task + 1 Assignee"]
  Target -- "MULTIPLE_EMPLOYEES" --> MultiMode{"Execution Mode?"}
  Target -- "ENTIRE_TEAM" --> CheckTeam{"Team ACTIVE & >= 1 Eligible Member?"}
  CheckTeam -- "No" --> Reject["400 / 409 Validation Error (Atomic Abort)"]
  CheckTeam -- "Yes" --> MultiMode

  MultiMode -- "COLLABORATIVE" --> CollabTx["Prisma TX: TaskAssignmentGroup + TeamMembershipSnapshots + 1 Shared Task + Task Lead (LEAD)"]
  MultiMode -- "INDIVIDUAL" --> IndivTx["Prisma TX: TaskAssignmentGroup + TeamMembershipSnapshots + N Independent Tasks (1 per Member)"]

  CollabTx --> CollabRun["Shared Status Sync + Lead-Only Submit Guard"]
  IndivTx --> IndivRun["Independent Task Start / Submit / Approve / Overdue"]
```

---

## 12. Prompt 2: Immutable Team Membership Snapshot Lifecycle

```mermaid
sequenceDiagram
  actor Admin
  participant API as "Tasks / AssignmentGroup API"
  participant DB as "PostgreSQL (TX)"
  actor Joiner as "Later Team Joiner"
  actor Removed as "Later Team Leaver"

  Admin->>API: "Assign ENTIRE_TEAM task (UKRI Division, 2 members)"
  API->>DB: "Freeze TaskAssignmentGroup + TeamMembershipSnapshots (sourceTeamName, statusSnapshotAt)"
  API-->>Admin: "201 Created"

  Note over Admin,DB: "Team roster mutates later (Joiner added, Leaver removed, Team renamed)"
  Joiner->>API: "Try GET /assignment-groups/:id or batch conversation"
  API-->>Joiner: "403 FORBIDDEN (Not in immutable snapshot)"
  Removed->>API: "Open existing task or batch conversation"
  API-->>Removed: "200 OK (Retains historical snapshot access)"

  Admin->>API: "DELETE /admin/assignment-groups/:groupId/participants/:leaverId"
  API->>DB: "Set isActiveParticipant = false, deactivate assignment & chat membership, log TASK_PARTICIPANT_REMOVED"
  Removed->>API: "Open batch conversation"
  API-->>Removed: "403 FORBIDDEN (Historical snapshot row preserved)"
```

---

## 13. Prompt 2: Task-Related Team Group Chat Architecture

```mermaid
flowchart LR
  subgraph Boundary["Strict Chat Scoping (Zero General Team Chat Rooms)"]
    TaskThread["Collaborative Task Chat (Conversation.taskId != NULL)"]
    BatchThread["Individual Batch Chat (Conversation.assignmentGroupId != NULL)"]
  end

  Check["PostgreSQL CHECK: DIRECT(directPairKey) OR TASK(taskId XOR assignmentGroupId)"] --> TaskThread
  Check --> BatchThread

  Admin["Admin / Snapshot Participants"] -- "POST / DELETE / Socket.IO" --> TaskThread
  Admin -- "GET /assignment-groups/:groupId/conversation" --> BatchThread
  Snapshot["TeamMembershipSnapshot (isActiveParticipant = true)"] -- "Authorizes Room Join & Push" --> BatchThread
  Revoke["Explicit Admin Removal -> chat:sync:required (PARTICIPANT_REVOKED)"] --> BatchThread
```

---

## 14. Prompt 2: Team Analytics Aggregation & Double-Counting Prevention

```mermaid
flowchart TD
  Query["GET /api/v1/admin/analytics/teams?preset=..."] --> Fetch["Load Active/Inactive Teams + TaskAssignmentGroups + Tasks + Snapshots"]
  Fetch --> Isolate["Strictly Exclude PersonalTask & PersonalTaskOccurrence"]
  Isolate --> ModeCheck{"Task Execution Mode?"}
  ModeCheck -- "COLLABORATIVE" --> SharedMetric["Count Task ONCE in teamTasksAssigned & collaborativeTaskCount; attribute 1 participation per active snapshot employee"]
  ModeCheck -- "INDIVIDUAL" --> BatchMetric["Count Each Task Instance in individualTaskInstanceCount; count Group ONCE in individualBatchCount"]
  SharedMetric --> Rollup["Compute On-Time %, Avg Completion & Review Hours, Per-Team Cards"]
  BatchMetric --> Rollup
```
