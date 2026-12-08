# 07 — Immutable Versioned Submissions & Link Management

## 1. Immutable Versioned Submission Architecture

Every time an Employee submits work (`IN_PROGRESS` → `SUBMITTED`) or resubmits after rejection (`REJECTED` → `SUBMITTED`), the backend creates a **brand-new, immutable `TaskSubmission` row** rather than updating an existing record.

### Versioning Mechanics
1. Inside `prisma.$transaction`:
   - Query `MAX(version)` for `taskId` (or `task.submissions.length + 1`).
   - Create `TaskSubmission` with `version = nextVersion` (`1, 2, 3...`), `decision = 'PENDING'`, `completionDescription`, `progressRemarks`, `isLateSubmission = now() > task.submissionDeadline`, and `submittedById = userId`.
   - Create associated `TaskLink` rows (`kind = 'SUBMISSION'`, `submissionId = submission.id`).
   - Update `Task.status = 'SUBMITTED'` and `Task.lastSubmittedAt = now()`.
2. **Review Immutability**:
   - When Admin approves or rejects (`POST /admin/tasks/:id/approve` or `/reject`), only the latest `PENDING` `TaskSubmission` is updated with `decision`, `adminFeedback`, `reviewedById`, and `reviewedAt`.
   - Once reviewed, that `TaskSubmission` version and its `TaskLink`s are **permanently read-only**.
   - On `GET /admin/tasks/:id`, `GET /employee/tasks/:id`, and `GET /employee/submissions`, all versions (`v1`, `v2`, `v3`...) are returned in descending order so both Admin and Employee can inspect the full revision and feedback trail.

---

## 2. External Reference & Submission URL Validation

Because MVP has **zero file storage**, all references and deliverables are exchanged as external URLs (Google Drive, GitHub, Google Docs, Figma, Notion, Loom, websites, etc.).

### Server & Client Validation Rules
1. **Required Fields**:
   - **Reference Links (Admin)**: Optional (`0` to `10` links per task).
   - **Submission Links (Employee)**: `0` to `10` links per submission, **provided** either `links.length >= 1` OR `completionDescription.trim().length >= 10`.
2. **Strict Backend-Enforced URL Validation & Security Policy**:
   - **Backend is authoritative**: Every URL is validated on the backend (Zod + `new URL()` + DNS/IP checks) even though the mobile client also validates inline for UX.
   - **Production Scheme Policy**: **HTTPS only (`https:`)**. Reject `http:`, `javascript:`, `data:`, `file:`, `ftp:`, `vbscript:`, `intent:`, and any other scheme.
   - **Development-Only Localhost Exception**: `http://localhost` / `http://127.0.0.1` is permitted **only** when `NODE_ENV === 'development'` **and** `ALLOW_LOCALHOST_HTTP_LINKS === 'true'`.
   - **Private-Network & SSRF Hygiene**: In production (and staging), reject `localhost`, `127.0.0.1`, `0.0.0.0`, `::1`, link-local (`169.254.0.0/16`), and private RFC-1918 IPv4 literals (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`).
   - **Length & Normalization**: Max `2048` characters for `url`; optional `label` max `120` characters; `domain` extracted server-side (`urlObj.hostname.replace(/^www\./, '')`) for clean display in Link Cards.

### Mobile Link-Opening Behavior
- Tapping any Reference Link or Submission Link verifies the allowed scheme client-side (`https://`, or `http://localhost` only in dev builds) and opens it via `Linking.openURL(url)` (or native in-app browser like `SFSafariViewController` / Chrome Custom Tabs), allowing seamless handoff to installed apps like Google Drive, Docs, Figma, or GitHub.
- If `Linking.canOpenURL` fails or throws, the app displays a calm Warm Minimal alert without crashing.
