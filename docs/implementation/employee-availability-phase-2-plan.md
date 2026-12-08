# Employee Availability & Break Management — Phase 2 Implementation Plan

**Phase:** 2 of 2 — Complete UI/UX, Admin Live Monitoring & Final QA  
**Status:** Pre-Implementation Plan  
**Date:** 2026-12-08  

---

## 1. Phase 1 Inspection Summary

Phase 1 backend, PostgreSQL schema/migrations, Socket.IO real-time foundation, and initial mobile wiring were verified working (`17` backend Jest suites / `75` tests passed; `10` mobile Jest suites / `52` tests passed; Android `assembleDebug` passed). Key Phase 2 gaps identified during inspection:

1. **Hardcoded Colors**: Phase 1 UI components (`EmployeeAvailabilityCard`, `AdminAvailabilitySummaryCard`, `AdminAvailabilityScreen`, `AdminEmployeeAvailabilityScreen`, `EmployeeBreakHistoryScreen`) used hardcoded hex literals (`#2E7D32`, `#D97706`, `#FEF3C7`, `#92400E`) instead of centralized `colors` tokens in `mobile/src/theme/colors.ts`.
2. **Real-Time Connection State Awareness**: `mobile/src/services/socketClient.ts` does not yet expose live Socket.IO connection state (`connected`, `reconnecting`, `disconnected`) or stale-event timestamp ordering guards (`incoming.statusUpdatedAt < current.statusUpdatedAt`) to React components.
3. **Offline Behavior & Distinction**: `EmployeeAvailabilityCard` currently displays DB status without highlighting when the mobile socket/network is disconnected (`Offline` vs `Available` truthfulness).
4. **Take a Break UX & Custom Return Time**: Phase 1 modal lacks dedicated break-type icons (`Lunch Break`, `Tea / Coffee Break`, `Personal Break`, `Other`), `10 minutes` quick preset, `"Take a Break"` / `"Start Break"` copy, optional custom time selector (`@react-native-community/datetimepicker`), keyboard-safe scroll wrapper, and future-timestamp validation feedback.
5. **Back to Work Confirmation & Feedback**: Needs optional lightweight confirmation (`ConfirmModal`) and clear inline success confirmation (`"You're back to work."`) and break-started toast/banner without mandatory text reasons.
6. **Admin Monitoring Depth & Responsive Polish**: Needs `Avatar` rows, clear summary KPI strip (`Total Employees`, `Available`, `On Break`, `Offline`), explicit filter chips (`All`, `Available`, `On Break`, `Offline`), last-known-status display for offline users, disconnected/reconnecting banner with manual refresh, `"No employees on break"` empty feedback, and read-only `"Availability & Break History"` link from `EmployeeDetailsScreen`.
7. **Break History Timeline & Pagination**: Needs date filter presets (`All`, `Today`, `Last 7 Days`, `Last 30 Days`), clean timeline/card presentation, `"Load more"` pagination using existing `page`/`limit`/`from`/`to` backend params, and non-overwhelming accessibility labels.

---

## 2. Design Tokens & Real-Time Architecture Upgrades

### 2.1 Semantic Theme Tokens (`mobile/src/theme/colors.ts`)
Add Warm Minimal break/presence tokens matching existing palette (`#F5F1E9`, `#EEE9DF`, `#FFFCF7`, `#292A26`, `#77766E`, `#A66B52`, `#EFE0D6`, `#75816B`):
- `statusBreakBg: '#F7EFE1'`
- `statusBreakBorder: '#E5CFA8'`
- `statusBreakText: '#8E6224'`
- Reuse existing green tokens (`colors.success`, `colors.statusApprovedBg`, `colors.statusApprovedBorder`, `colors.statusApprovedText`) for `AVAILABLE` / `ONLINE`, `colors.warning` + `statusBreak*` for `ON_BREAK` (never red), and `colors.neutral` + `colors.statusNotStarted*` for `OFFLINE` / `UNCONFIRMED`.

### 2.2 Socket.IO State & Out-of-Order Protection (`mobile/src/services/socketClient.ts`)
- Maintain observable `SocketConnectionState = 'connected' | 'connecting' | 'reconnecting' | 'disconnected'`.
- Export `getSocketConnectionState()`, `subscribeSocketConnectionState()`, and React hook `useSocketConnectionState()`.
- Update `applyAvailabilityEventToCaches()` with **monotonic timestamp reconciliation**: if a cached record has a newer `statusUpdatedAt` timestamp than the incoming event's `statusUpdatedAt` (e.g., delayed packet arriving after reconnect fetch), ignore stale `workStatus`/`activeBreak` overwrites while preserving newer `lastSeenAt` if later.
- Trigger `reconcileAvailabilityAfterReconnect()` on `connect`, `reconnect`, and `AppState` `'active'`.

---

## 3. Mobile Screen & Component Integration Plan

1. **Employee Dashboard (`EmployeeDashboardScreen.tsx` + `EmployeeAvailabilityCard.tsx` + `TakeBreakModal.tsx`)**:
   - **AVAILABLE**: Green indicator, `"Available"`, `"You are currently available for work."`, primary CTA `"Take a Break"`.
   - **ON_BREAK**: Warm orange indicator, `"On Break"`, break type icon + label, started time, smooth elapsed duration ticker (`tabularNums`, recalculated immediately on `AppState` resume, screen-reader calm via `accessibilityLiveRegion="none"`), expected return time if set (informational), primary CTA `"Back to Work"`.
   - **UNCONFIRMED**: Clear initial state `"Status Not Confirmed"`, primary `"Mark Available"` + secondary `"Take a Break"`.
   - **OFFLINE / DISCONNECTED**: Dedicated connection banner (`"Connection lost — showing last known status. Updates will sync when you reconnect."`), disabling live guarantee while keeping `"Mark Available"` / `"Take a Break"` / `"Back to Work"` error handling honest.
   - **Take a Break Modal (`TakeBreakModal.tsx`)**: Title `"Take a Break"`, subtitle `"Select the type of break you are taking."`, icon cards/chips for Lunch, Tea/Coffee, Personal, Other, expected return presets (`No estimate`, `10 min`, `15 min`, `30 min`, `1 hour`, `Custom time` via `DateTimePicker` with future validation), `"Start Break"` + `"Cancel"`, loading spinner + error banner.
   - **Back to Work Confirmation**: Lightweight `ConfirmModal` (`"Back to Work?"`) -> server call -> inline `"You're back to work."` confirmation banner.

2. **Break History (`EmployeeBreakHistoryScreen.tsx`)**:
   - Date preset filter (`All`, `Today`, `7 Days`, `30 Days`) + Break Type filter chips (`All`, `Lunch`, `Tea / Coffee`, `Personal`, `Other`).
   - Clean timeline cards displaying icon, break type label, date, start time, expected return time (when set), return time (or `In Progress`), formatted duration, and status pill (`Active` / `Completed`), plus `"Load More"` pagination.

3. **Admin Monitoring (`AdminAvailabilitySummaryCard.tsx`, `AdminAvailabilityScreen.tsx`, `AdminEmployeeAvailabilityScreen.tsx`, `EmployeeDetailsScreen.tsx`)**:
   - Preserve Admin 5-tab bar (`Overview`, `Tasks`, `Employees`, `Activity`, `Profile`) and `AdminAvailability` + `AdminEmployeeAvailability` stack routes; add subtle `"Availability & Breaks"` action in `EmployeeDetailsScreen.tsx`.
   - **Summary KPI Strip**: `Total Employees`, `Available` (green), `On Break` (orange), `Offline` (grey) sourced from `GET /admin/availability`.
   - **Live Status Banner**: Displays `"Live sync active"` when Socket.IO is connected vs amber `"Connection disconnected — updates may be delayed. Reconnecting..."` + Retry button when offline/reconnecting.
   - **Employee Rows**: `Avatar` initials, employee name + role, separate work status badge & connection badge (`Online` vs `Offline · Last seen ... · Last known: ...`), active break card (break type icon + label, started at, expected return or `No expected return time`, live elapsed duration).
   - **Filters & Empty States**: `All`, `Available`, `On Break`, `Offline` filter chips + name search + context-aware empty states (`"No employees on break"`, `"No matching employees"`).
   - **Read-only Employee Detail**: `AdminEmployeeAvailabilityScreen` displays permitted snapshot + break history only (zero Admin status mutation actions, zero personal productivity data).

---

## 4. Accessibility, Responsive & QA Strategy

- Minimum 44dp touch targets (`touchTarget.minHeight`), `minWidth: 0` + `flexWrap: 'wrap'` across all rows, safe-area padding, `KeyboardAvoidingView` on modals, `fontVariant: ['tabular-nums']` on counters/timers.
- Screen-reader labels (`accessibilityRole`, `accessibilityLabel`, `accessibilityState`) pairing text with color indicators; `importantForAccessibility` / non-live timer region so ticking seconds don't interrupt VoiceOver/TalkBack.
- Automated QA suites:
  - Backend full suite (`prisma validate`, `migrate status`, `typecheck`, `lint`, `build`, `npm test` including `employeeAvailability.test.ts` & `employeeAvailabilityRealtime.test.ts`).
  - Mobile full suite (`tsc --noEmit`, `lint` with 0 errors and cleaned warnings in availability modules, `npx jest` testing Employee Available/OnBreak/Offline/TakeBreakModal/Return/History/Error/Reconnect and Admin Summary/Filters/Search/Realtime Start+End+Offline+Reconnect/Empty/Error).
  - Android `assembleDebug` + emulator verification + Phase 2 completion report.
