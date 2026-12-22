# TaskFlow Database CSV Export & Safe Import Tool — Implementation Report

> **Safety Confirmation:** **Production database import was NOT executed. No production database write was performed.**

## 1. Overview & Architecture

The TaskFlow Database Transfer utility (`backend/scripts/database-transfer/`) provides an application-level, reusable PostgreSQL CSV export and dry-run-first import pipeline driven directly by Prisma (`@prisma/client` / `Prisma.dmmf.datamodel`) and maintained streaming CSV libraries (`csv-stringify`, `csv-parse`).

- **No `pg_dump` / `pg_restore`:** All exports and imports execute through parameterized Prisma queries and streamed RFC 4180 CSV files.
- **Strict Separation from API Runtime:** All transfer scripts live under `backend/scripts/database-transfer/` and are never imported by Express controllers, services, workers, or socket handlers.
- **No Schema Mutation:** Existing `backend/prisma/schema.prisma` models, tables, indexes, and constraints were left untouched.

### Delivered Modules (`backend/scripts/database-transfer/`)

| Module | Responsibility |
|---|---|
| [index.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/index.ts) | CLI dispatcher (`audit`, `export`, `inspect`, `import`) with strict flag validation (`--help`, `--output`, `--input`, `--dry-run`, `--apply`, `--conflict-policy`, `--batch-size`, `--allow-same-db-dry-run`, `--target-production`, `--confirm-target-db`, `--acknowledge-backup`, `--confirm-production-import`). |
| [config.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/config.ts) | Environment configuration loader (`TASKFLOW_EXPORT_DATABASE_URL`, `TASKFLOW_IMPORT_DATABASE_URL`, `TASKFLOW_DATABASE_ENV`, `TASKFLOW_TRANSFER_BATCH_SIZE`), URL scheme check, SHA-256 fingerprinting (`db_fp_<12hex>`), logical database name extraction, secret redaction, path traversal protection, and production confirmation constant. |
| [transfer-manifest.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/transfer-manifest.ts) | Explicit classification manifest (`TRANSFER_MODEL_MANIFEST`) for all **44** Prisma models, `assertAllModelsClassified()` fail-fast check, per-model `mutableUpdateAllowlist` (excluding credentials/immutable audit columns), and cross-boundary nullable FK sanitization rules (`EmployeeAvailabilityEvent.presenceSessionId -> null`). |
| [schemaInspector.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/schemaInspector.ts) | Dynamic `Prisma.dmmf.datamodel` introspection mapping Prisma names to physical `@map` / `@@map` table & column names, PKs, uniques, FK relations, self-references, scalar/JSON/array/DateTime/Decimal/BigInt/Bytes types, and `assertNoUnsupportedTypes()`. |
| [dependencyResolver.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/dependencyResolver.ts) | Directed dependency graph construction over `INCLUDED` models, Tarjan strongly connected component detection, Kahn topological sort, two-phase nullable cycle deferral (`User(createdById)->User`, `Message(replyToMessageId)->Message`), and non-nullable cycle abort. |
| [csvCodec.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/csvCodec.ts) | Lossless serialization/deserialization preserving SQL `NULL` (`""`) vs empty string (`EMPTY_STRING_SENTINEL = "__TASKFLOW_EMPTY__"`) vs escaped sentinel literals (`ESCAPED_STRING_PREFIX = "__TASKFLOW_ESC__:"`), JSON values (`"null"` vs SQL `NULL`), ISO 8601 UTC DateTimes, `Decimal`, `BigInt`, `Bytes`, `Int[]`, booleans, and enums. |
| [csvWriter.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/csvWriter.ts) | Streaming UTF-8 CSV writer with header output even for zero-row tables and live SHA-256 calculation. |
| [csvReader.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/csvReader.ts) | Streaming CSV reader with `bom: true`, header exact-match verification, and file SHA-256 computation. |
| [validation.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/validation.ts) | Row-by-row type/enum/JSON/ISO-Date/PK/in-CSV-duplicate validator plus target-database foreign key reference verification (`INVALID_JSON`, `INVALID_DATE`, etc.). |
| [conflictResolver.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/conflictResolver.ts) | Existing PK and unique-constraint collision checks implementing `skip` (default), `fail`, and allowlisted `update` (blocking credential overwrites such as `User.passwordHash`). |
| [transactionManager.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/transactionManager.ts) | Chunked transactional importer (`DEFAULT_BATCH_SIZE = 500`), Phase A insert/update with deferred cycle fields nulled, Phase B deferred relation restoration (`User.createdById`, `Message.replyToMessageId`). |
| [export.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/export.ts) | `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY` snapshot CSV export across all 34 `INCLUDED` tables in dependency order, plus manifest, checksums, dependency map, storage manifest, and markdown/JSON reports. |
| [import.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/import.ts) | Multi-layer guarded dry-run (default) and `--apply` import orchestrator, verifying bundle integrity, resolving conflicts/FKs, executing two-phase transactional writes only when explicitly requested and permitted, and generating import audit reports. |
| [storageManifest.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/storageManifest.ts) | Metadata-only inventory of `VoiceNote` storage keys, local vs external (`LOCAL` vs S3/Cloudinary) detection, on-disk existence verification against `VOICE_STORAGE_LOCAL_DIR`, and explicit warnings (`manualTransferRequired`). |
| [reportGenerator.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/reportGenerator.ts) | Writes `manifest.json`, `checksums.sha256`, `dependency-order.json`/`.md`, `transfer-manifest.json`/`.md`, `export-report.json`/`.md`, and import outputs (`summary.json`, `import-report.md`, `conflicts.csv`, `invalid-rows.csv`, `missing-foreign-keys.csv`, `skipped-rows.csv`). |

---

## 2. Schema Inventory & Classification Summary

Verified via `npm run db:transfer:audit` and documented in [schema-audit.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/database-transfer/schema-audit.md):

- **Total Prisma Models:** `44`
- **Unclassified Models:** `0` (enforced fail-fast by `assertAllModelsClassified()`)
- **Included (`INCLUDED`):** `34` domain/business tables (`User`, `NotificationPreference`, `Team`, `TeamMembership`, `TeamMembershipEvent`, `TaskAssignmentGroup`, `TeamMembershipSnapshot`, `Task`, `TaskAssignment`, `TaskSubmission`, `TaskLink`, `TaskActivity`, `Notification`, `MonthlyReportDelivery`, `PersonalTaskCategory`, `PersonalTask`, `PersonalTaskRecurrence`, `PersonalTaskOccurrence`, `PersonalTaskReminder`, `PersonalTaskActivity`, `EmployeeBreakSession`, `EmployeeAvailabilityEvent`, `Conversation`, `ConversationParticipant`, `Message`, `MessageReaction`, `MessageReceipt`, `MessageEditHistory`, `Meeting`, `MeetingParticipant`, `VoiceNote`, `VoiceNoteMarker`, `VoiceNoteTaskLink`, `VoiceNoteAuditEvent`)
- **Excluded (`9` total):**
  - `EXCLUDED_SECURITY` (`4`): `RefreshToken`, `DeviceToken`, `PasswordResetToken`, `EmployeeInvitationToken`
  - `EXCLUDED_RUNTIME` (`3`): `EmployeePresenceSession`, `EmployeeAvailability`, `ChatPresence`
  - `EXCLUDED_TEMPORARY` (`2`): `NotificationOutbox`, `MeetingReminder`
- **Manual Review Required (`MANUAL_REVIEW_REQUIRED`):** `1` (`BuzzerCall`) — intentionally omitted from default transfer bundles unless explicitly promoted after audit.
- **Deferred Cyclic / Self-Referencing Foreign Keys:**
  - `User(createdById) -> User`
  - `Message(replyToMessageId) -> Message`
- **Cross-Boundary FK Sanitization:**
  - `EmployeeAvailabilityEvent.presenceSessionId` is explicitly nullified during export because `EmployeePresenceSession` is `EXCLUDED_RUNTIME`.
- **External Binary Storage:**
  - `VoiceNote` rows are metadata-exported (`INCLUDED`); `storage-manifest.json` audits audio object storage keys and flags `manualTransferRequired: true` so operators know audio files are never moved by CSV import.

---

## 3. Data Integrity & Security Controls

1. **Snapshot Export Consistency:** Uses `prisma.$transaction(...)` with `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY` inside PostgreSQL so all 34 tables reflect a consistent point-in-time snapshot.
2. **Tamper & Schema Checks:** Exported CSVs include SHA-256 digests in both `manifest.json` and `checksums.sha256`; `inspect` and `import` abort on any checksum mismatch or header drift.
3. **Dry-Run Default:** `runDatabaseImport` and `npm run db:transfer:import` default strictly to `dryRun: true` and reject contradictory `--dry-run` + `--apply` combinations or unknown CLI flags.
4. **Multi-Layer Production Write Guards:** Writing to `TASKFLOW_DATABASE_ENV=production` is blocked unless **all** of the following are present:
   - `--apply`
   - `--target-production`
   - `--confirm-target-db <exact logical DB name>`
   - `--acknowledge-backup`
   - `--confirm-production-import "I HAVE REVIEWED THE PRODUCTION IMPORT"`
   - Source and target connection fingerprints differ (`export !== import` on `--apply`).
5. **Credential & Secret Safety:**
   - Never prints raw database URLs, passwords, tokens, or `.env` values in CLI logs, `manifest.json`, or reports (uses `db_fp_<hash>` and redaction helpers).
   - Git safety verified in `.gitignore` excluding `**/database-transfers/*` (except `.gitkeep`) and transfer artifacts/CSVs.
   - `mutableUpdateAllowlist` on `User` omits `passwordHash`, role changes, and security/deleted fields so `--conflict-policy update` cannot overwrite account passwords.

---

## 4. Verification Results (Latest Post-Final-Edit Runs)

### 4.1 Targeted Database Transfer Tests (`tests/databaseTransferUnit.test.ts` & `tests/databaseTransferIntegration.test.ts`)

Command: `cd backend; npx jest tests/databaseTransferUnit.test.ts tests/databaseTransferIntegration.test.ts --runInBand`

- **Result:** **2 passed, 2 total suites (`8 passed, 8 total` tests)** — exit code `0`.
  - `tests/databaseTransferUnit.test.ts` (4/4): schema classification & fail-fast on unclassified models, CSV codec lossless null/empty/JSON/Date/special types, dependency cycle deferral & CLI flag safety guards.
  - `tests/databaseTransferIntegration.test.ts` (4/4 against local `taskflow_test` on PostgreSQL port `5433`):
    1. Exports all 34 `INCLUDED` tables (including empty tables with CSV headers), preserves special types/nulls, excludes security/runtime/temporary models, and writes storage + checksum manifests.
    2. Dry-run validation without mutating the target DB, detecting checksum/manifest tampering, PK/unique conflicts, missing foreign keys, malformed JSON (`INVALID_JSON`), and invalid dates (`INVALID_DATE`).
    3. Full transactional multi-batch `--apply` import into `taskflow_test`, restoring two-phase circular FKs (`User.createdById`, `Message.replyToMessageId`), enforcing `skip`/`fail`/allowlisted `update` (without leaking or overwriting `passwordHash`), and blocking unconfirmed production writes.
    4. Detects both malformed JSON (`INVALID_JSON`) and invalid DateTime values (`INVALID_DATE`) cleanly into `invalid-rows.csv` (`invalidRows === 2`).

### 4.2 Safe CLI Workflow Verification (Non-Production Only)

Executed end-to-end against local development (`taskflow_dev`) and dry-run against local test (`taskflow_test`):

1. `npm run db:transfer:audit` -> Exit `0` (`44` models: `34` included, `9` excluded, `1` manual review `BuzzerCall`, `0` unclassified).
2. `npm run db:transfer:export -- --output ./database-transfers/verify-dev-export` -> Exit `0` (`EXPORT_COMPLETE`, `34` tables, `352` rows exported from `taskflow_dev`, fingerprint `db_fp_fe213c77e6a0`).
3. `npm run db:transfer:inspect -- --input ./database-transfers/verify-dev-export` -> Exit `0` (`VERIFIED`, `34` tables verified, `352` rows, `storageSummary.manualTransferRequired: true` for `1` `VoiceNote` reference).
4. `TASKFLOW_DATABASE_ENV=test` `npm run db:transfer:import -- --input ./database-transfers/verify-dev-export --dry-run` -> Exit `0` (`DRY_RUN`, `totalRows: 352`, `wouldInsert: 352`, `inserted: 0`, `updated: 0`, `missingForeignKeys: 0`, `invalidRows: 0`, `deferredUpdatesPlanned: 3`).
5. Temporary verification output directories were deleted after verification and verified clean via `git status -u --short`.

### 4.3 TypeScript Build & Full Backend Regression Suite

- `cd backend; npm run build` -> Exit `0` (`tsc` succeeded cleanly).
- `cd backend; npx tsc --noEmit scripts/database-transfer/index.ts --esModuleInterop --module commonjs --target es2022 --moduleResolution node --strict --skipLibCheck` -> Exit `0`.
- `cd backend; npx jest --runInBand` -> **28 passed, 1 failed, 29 total suites (`118 passed, 2 failed, 120 total` tests)**:
  - The single failing suite (`tests/meetingNotificationsAndReminders.test.ts`, 2 pre-existing timezone formatting assertions expecting `'Asia/Kolkata'` vs rendered `'(IST)'` and `'11:00 AM - 12:00 PM'` vs `'8:30 PM - 9:30 PM'`) is unrelated to database transfer and was left unmodified.

---

## 5. Production Confirmation

- **Production database import was NOT executed. No production database write was performed.**
- Runbook and usage instructions are documented in [docs/database-transfer/README.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/database-transfer/README.md) and linked from [README.md](file:///c:/Users/Central%20library/Desktop/Task_manager/README.md).
