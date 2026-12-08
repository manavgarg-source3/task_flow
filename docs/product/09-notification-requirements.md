# 09 — Notification Requirements

TaskFlow uses a multi-channel notification system combining **Firebase Cloud Messaging (Push)**, **Transactional Email**, and **In-App Notifications** to keep work moving without causing alert fatigue.

---

## 1. Notification Channels

| Channel | Role in TaskFlow | Delivery & Preferences |
| :--- | :--- | :--- |
| **In-App** | Always-on chronological inbox (`Notification Center` / `Notifications` tab) with unread badge count. | Persisted in DB; cannot be disabled so an audit trail always exists inside the app. |
| **Push (FCM)** | Real-time mobile alerts for time-sensitive events; supports deep linking to `TaskDetails` / `SubmissionReview`. | User can toggle Push Notifications in `Settings` (OS permission also respected). |
| **Email** | Reliable backup for critical milestones, account onboarding, password resets, and deadline escalations. | User can toggle non-critical Email Notifications in `Settings` (security/credential emails always send). |

---

## 2. Employee Notification Matrix

| Event | Trigger Condition | Push | Email | In-App | Deep Link Target |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Task Assigned** | Admin creates or reassigns a task to Employee | Yes | Yes | Yes | `TaskDetails(taskId)` |
| **Deadline Approaching** | Scheduled job: 24h (and/or 2h) before `submissionDeadline` while `NOT_STARTED` / `IN_PROGRESS` / `REJECTED` | Yes | Optional | Yes | `TaskDetails(taskId)` |
| **Task Updated** | Admin edits title, description, instructions, files, or changes deadline | Yes | No (Yes if deadline changed) | Yes | `TaskDetails(taskId)` |
| **Submission Approved** | Admin approves Employee's submission (`APPROVED`) | Yes | Yes | Yes | `TaskDetails(taskId)` |
| **Submission Rejected** | Admin rejects Employee's submission (`REJECTED`) with feedback | Yes | Yes | Yes | `TaskDetails(taskId)` |
| **Admin Feedback** | Admin posts review feedback / closing note on submission | Yes | Yes | Yes | `TaskDetails(taskId)` |
| **Task Cancelled** | Admin cancels an active task assigned to Employee | Yes | Yes | Yes | `TaskDetails(taskId)` |

---

## 3. Admin Notification Matrix

| Event | Trigger Condition | Push | Email | In-App | Deep Link Target |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Task Started** | Employee transitions `NOT_STARTED` → `IN_PROGRESS` | Yes (configurable) | No | Yes | `TaskDetails(taskId)` |
| **Progress Updated** | Employee posts a progress remark | Yes (configurable) | No | Yes | `TaskDetails(taskId)` |
| **Work Submitted** | Employee transitions `IN_PROGRESS` → `SUBMITTED` | Yes | Yes | Yes | `SubmissionReview(taskId)` |
| **Deadline Missed** | Scheduled job: `now > submissionDeadline` and task still `NOT_STARTED` / `IN_PROGRESS` / `REJECTED` (sent once per deadline breach) | Yes | Yes | Yes | `TaskDetails(taskId)` |
| **Work Resubmitted** | Employee transitions `REJECTED` → `SUBMITTED` | Yes | Yes | Yes | `SubmissionReview(taskId)` |

---

## 4. Copy & Tone Guidelines (Warm Minimal)

Notification copy should be **concise, human, and informative**—never robotic or alarmist:
- **Task Assigned**: *"New task assigned: Q3 Inventory Audit — Due Nov 28"*
- **Deadline Approaching**: *"Reminder: Q3 Inventory Audit is due in 24 hours"*
- **Submission Rejected**: *"Revision requested on Q3 Inventory Audit: 'Please include warehouse B totals.'"*
- **Work Submitted (Admin)**: *"Marcus submitted Q3 Inventory Audit for review"*
- **Deadline Missed (Admin)**: *"Overdue: Q3 Inventory Audit (Marcus) passed its deadline"*

---

## 5. Deduplication & Throttling Rules

1. **Deadline Approaching / Missed**: Track `reminderSentAt` and `overdueAlertSentAt` flags on the task (reset if Admin extends the deadline) so scheduled cron jobs never send duplicate alerts.
2. **Rapid Edits**: If Admin edits multiple fields in one save, emit a single `TASK_UPDATED` notification summarizing the update.
3. **Deactivated Employees**: Suppress all Push and Email notifications for deactivated accounts.
