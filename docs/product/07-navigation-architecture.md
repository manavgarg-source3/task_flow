# 07 — Navigation Architecture

## 1. Navigation Strategy

TaskFlow uses **React Navigation** with a strict **role-gated root navigator**. The root navigator inspects the authenticated user's role (`ADMIN` | `EMPLOYEE`) and session state (`UNAUTHENTICATED` | `MUST_CHANGE_PASSWORD` | `AUTHENTICATED`) to mount only the authorized navigation tree.

- **No shared tab bar with hidden tabs**: Admin and Employee each have a dedicated Bottom Tab Navigator tailored to their daily responsibilities.
- **Native Stack inside each Tab (or Root Modal/Stack)**: List-to-detail transitions push onto a native stack, hiding the bottom tab bar on deep creation/review forms so forms have maximum vertical breathing room.
- **Native Conventions**:
  - iOS: Edge swipe-back gesture, safe-area insets, modal sheet presentations where appropriate.
  - Android: Hardware back button handling (with unsaved-changes confirmation on Create/Edit Task and Work Submission), edge-to-edge status bar styling in Warm Ivory (`#F5F1E9`).

---

## 2. Navigation Hierarchy Diagram

```mermaid
flowchart TD
    Root[Root Navigator] --> Splash[Splash Screen]
    Splash --> AuthCheck{Session Valid?}
    AuthCheck -- No --> AuthStack[Auth Stack]
    AuthStack --> Login[Login]
    AuthStack --> Forgot[Forgot Password]
    AuthStack --> Reset[Reset Password]

    AuthCheck -- Yes, Must Change Password --> ForcePwd[Change Password Screen]
    ForcePwd --> RoleCheck

    AuthCheck -- Yes --> RoleCheck{User Role?}

    RoleCheck -- ADMIN --> AdminTabs[Admin Bottom Tabs]
    AdminTabs --> AT1[Overview]
    AdminTabs --> AT2[Tasks]
    AdminTabs --> AT3[Employees]
    AdminTabs --> AT4[Activity]
    AdminTabs --> AT5[Profile]

    RoleCheck -- EMPLOYEE --> EmpTabs[Employee Bottom Tabs]
    EmpTabs --> ET1[Home]
    EmpTabs --> ET2[My Tasks]
    EmpTabs --> ET3[Notifications]
    EmpTabs --> ET4[Profile]
```

---

## 3. Admin Navigation Map

### Bottom Tabs (5 Tabs)
| Tab | Icon (Line) | Root Screen | Purpose |
| :--- | :--- | :--- | :--- |
| **Overview** | `layout-grid` / `home` | Admin Dashboard | Team KPIs, awaiting approval queue, overdue alerts, recent activity. |
| **Tasks** | `check-square` / `list-todo` | Task List | Search, filter, create, and manage all tasks. |
| **Employees** | `users` | Employee List | Search, onboard, activate/deactivate, and inspect employees. |
| **Activity** | `activity` / `clock` | Activity History | Organization-wide chronological audit feed. |
| **Profile** | `user` | Profile | Admin account, Notification Center shortcut, Settings, Logout. |

### Admin Stack & Modal Routes
- From **Overview**:
  - → `TaskDetails` (tap any recent activity or overdue item)
  - → `Tasks` tab pre-filtered (e.g., `status=SUBMITTED`, `overdue=true`, `status=IN_PROGRESS`)
  - → `CreateTask` (modal/stack via `+ New Task`)
  - → `NotificationCenter` (bell icon in header)
- From **Tasks**:
  - → `CreateTask` (`+ New Task`)
  - → `TaskDetails` → `EditTask` | `SubmissionReview` | `EmployeeDetails`
- From **Employees**:
  - → `AddEmployee` (`+ Add Employee`)
  - → `EmployeeDetails` → `EmployeePerformance` | `TaskDetails` | `CreateTask` (pre-filled employee)
- From **Profile**:
  - → `NotificationCenter`
  - → `Settings` (notification preferences, change password)

---

## 4. Employee Navigation Map

### Bottom Tabs (4 Tabs)
| Tab | Icon (Line) | Root Screen | Purpose |
| :--- | :--- | :--- | :--- |
| **Home** | `home` | Employee Dashboard | Personal metrics, Today's Tasks, Upcoming Deadlines, Rejected alert. |
| **My Tasks** | `check-square` | My Tasks | Filterable list (Today, Upcoming, Previous, Overdue, All Tasks). |
| **Notifications** | `bell` | Notifications | In-app notification inbox with unread badge count. |
| **Profile** | `user` | Profile | Employee info, Submission History, Rejected Tasks shortcut, Settings, Logout. |

### Employee Stack & Modal Routes
- From **Home**:
  - → `TaskDetails`
  - → `MyTasks` tab pre-selected to filter (`Today`, `Upcoming`, `Overdue`)
  - → `RejectedTasks` (from Action Required banner)
- From **My Tasks**:
  - → `TaskDetails` → `ProgressUpdate` (bottom sheet or screen) | `WorkSubmission`
- From **Notifications**:
  - → `TaskDetails` (deep link to the referenced task)
- From **Profile**:
  - → `SubmissionHistory` → `TaskDetails`
  - → `RejectedTasks` → `TaskDetails`
  - → `Settings` (notification preferences, change password)

---

## 5. Deep Linking & Notification Routing

When a user taps a push notification (or an in-app notification row):
1. App verifies active session and role match.
2. Navigates directly to the target screen:
   - Task events (`TASK_ASSIGNED`, `DEADLINE_APPROACHING`, `TASK_UPDATED`, `TASK_STARTED`, `PROGRESS_UPDATED`, `DEADLINE_MISSED`) → `TaskDetails(taskId)`
   - Submission events for Admin (`WORK_SUBMITTED`, `WORK_RESUBMITTED`) → `SubmissionReview(taskId)` (or `TaskDetails(taskId)`)
   - Review result for Employee (`SUBMISSION_APPROVED`, `SUBMISSION_REJECTED`, `ADMIN_FEEDBACK`) → `TaskDetails(taskId)`
3. Pressing Back from a deep-linked `TaskDetails` returns cleanly to the user's root tab (`Overview` for Admin, `Home` for Employee) rather than exiting the app.
