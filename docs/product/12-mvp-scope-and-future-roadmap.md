# 12 — MVP Scope, Assumptions & Future Roadmap

## 1. MVP Scope (Phase 2+ Build Target)

The MVP is intentionally focused on delivering a **rock-solid, commercial-grade core loop** without feature bloat:

### Included in MVP
- **Authentication**: Admin-created Employee accounts, Login, Mandatory first-login password change, Forgot/Reset Password, Change Password, JWT + Refresh Token rotation.
- **Admin Core**: Overview Dashboard, Employee List / Add / Details / Activate-Deactivate / Performance, Task List / Create / Edit / Reassign / Cancel / Change Deadline, Submission Review (Approve / Reject with mandatory feedback), Activity History, Notification Center.
- **Employee Core**: Home Dashboard, My Tasks (Today, Upcoming, Previous, Overdue, All), Task Details (with Reference Links), Start Task, Progress Update & Remarks, Work Submission (multiple Submission URLs + Completion Description + Progress Remarks), Rejection Feedback & Versioned Resubmission, Submission History, Rejected Tasks, Notifications tab.
- **Notifications**: Push (FCM), Email, and In-App notifications with settings toggles.
- **Warm Minimal Design System**: Full token implementation, custom components, native iOS/Android polish.

---

## 2. Explicit Non-Goals for MVP

To protect timeline and quality, the following are **excluded** from MVP:
- Direct file uploads, document/image/PDF storage, or external storage infrastructure (AWS S3, Cloudinary, Firebase Storage). Reference and submission deliverables use validated external HTTPS URLs in MVP.
- Public self-registration or OAuth social logins (Google/Apple).
- Web application or desktop dashboard.
- Multi-assignee tasks or sub-tasks / checklists.
- Real-time 1:1 or group chat messaging (structured Progress Remarks and Admin Feedback cover operational communication).
- Recurring / repeating task templates.
- Time tracking / timesheets or payroll integration.
- Complex Gantt charts, Kanban drag-and-drop boards, or decorative analytics.
- Full offline-first SQLite sync engine (MVP uses React Query cache + clear online-required mutation guards).

---

## 3. Recorded Assumptions & Open Decisions

The following assumptions are documented for stakeholder confirmation before Phase 2 implementation begins:

| # | Topic | Current Assumption | Decision Needed Before Phase 2 |
| :--- | :--- | :--- | :--- |
| 1 | **Workspace Tenancy** | Single organization per deployment; multiple Admins allowed, all sharing visibility of all Employees and Tasks. | Confirm if multi-tenant organizations or department-scoped Admins are needed. |
| 2 | **Login Identifier** | Email + Password (with optional Employee ID display). | Confirm whether Employees always have valid email addresses (required for Forgot Password & Email notifications). |
| 3 | **External Links Policy** | Tasks and submissions accept multiple validated `https://` / `http://` URLs (Drive, GitHub, Figma, Docs, websites) with optional labels; max 10 links per task/submission. | Confirm maximum link count per task/submission and whether `http://` (non-TLS) should be allowed or `https://` only. |
| 4 | **First-Login Password** | Employees must change their Admin-generated temporary password on first login. | Confirm if mandatory or optional. |
| 5 | **Deadline Time Granularity** | `submissionDeadline` includes both Date and Time (defaulting to end-of-day `18:00` or `23:59` local time). | Confirm default deadline time and timezone handling (organization timezone vs. device timezone). |

---

## 4. Future Roadmap (Post-MVP)

### Phase 3: Operational Efficiency
- **Task Templates & Recurring Tasks**: Weekly/monthly checklists and reusable task blueprints.
- **Sub-tasks / Checklists**: Lightweight step-by-step items inside a parent task.
- **Direct File Storage (Optional Future Enhancement)**: Add S3/Cloudinary document, image, and PDF uploads if teams later require hosted attachments beyond external URLs.

### Phase 4: Scale & Insights
- **Department / Team Grouping**: Group employees by department with Team Lead sub-admin roles.
- **CSV / PDF Executive Reports**: Exportable monthly team performance and compliance reports.
- **Offline Queue**: Background sync queue for progress updates and draft submissions in low-connectivity field environments.
