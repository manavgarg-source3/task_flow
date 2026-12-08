# TaskFlow — Phase 3.8: End-to-End QA Plan

## 1. Scope
End-to-end verification of:
- Backend (`backend/`): Express + TypeScript + Prisma + PostgreSQL (`taskflow_test`), Auth/RBAC, Employee Management, Task Lifecycle & Submissions, Notifications & Transactional Outbox, Background Worker, Deadline Scheduler.
- Mobile (`mobile/`): React Native CLI + TypeScript, Keychain token storage, Axios interceptors, TanStack Query, Notifee + FCM, Android debug build.

## 2. Test Matrix
1. **Authentication & RBAC**: Admin/Employee login, invalid credentials, inactive employee, mandatory password change, access token expiry, refresh-token rotation & reuse detection, logout/logout-all, session restoration, 401/403 enforcement.
2. **Admin & Employee Workflows**: Employee creation & invitation acceptance, task creation, deadline change, reassignment, cancellation, start task, progress update, versioned submission & resubmission, approval/rejection, activity history.
3. **Edge Cases & Security**: Invalid dates, overdue calculation, duplicate/concurrent submissions, IDOR prevention, cross-user notification access, URL validation, secret hygiene.
4. **Automated Checks**:
   - Backend: `npm run typecheck`, `npm run lint`, `npm test`, `npm run prisma:validate`, `npx prisma migrate status`
   - Mobile: `npx tsc --noEmit`, `npm run lint`, `npm test`, `cd android && ./gradlew assembleDebug`
5. **Deferred**: Physical-device native push notification tests (foreground/background/lock-screen/terminated-app on real Android/iOS hardware) are explicitly deferred.
