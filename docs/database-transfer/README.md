# TaskFlow Development Database CSV Export & Safe Import Tool

## 1. Architecture
Application-level PostgreSQL CSV export and guarded import utility located in `backend/scripts/database-transfer/` (isolated from runtime API/worker modules under `backend/src/`):
- Reads model/table/column/constraint metadata dynamically from `Prisma.dmmf.datamodel` (`schemaInspector.ts`).
- Classifies every Prisma model explicitly in `transfer-manifest.ts` (`audit` / `export` fail fast if any model is unclassified).
- Uses `csv-stringify` and `csv-parse` for streaming RFC 4180 CSV reads/writes (`csvWriter.ts`, `csvReader.ts`, `csvCodec.ts`).
- Validates target rows and foreign keys before writes (`validation.ts`, `conflictResolver.ts`, `transactionManager.ts`).

---

## 2. Schema Audit Results
See [`docs/database-transfer/schema-audit.md`](schema-audit.md).
- **Total Prisma Models**: **44**
- **Included**: **34** models
- **Excluded**: **9** models (`4` security, `3` runtime/presence, `2` temporary worker queues)
- **Manual Review Required**: **1** model (`BuzzerCall`)
- **Unclassified**: **0**
- **Unsupported Types**: **0** (`Decimal`, `BigInt`, `Bytes`, `Int[]`, `String[]`, `Json`, `DateTime`, `Enum`, `Boolean`, `Int`, `Float`, `String` are supported explicitly).

---

## 3. Included Tables (34 Models)
`User`, `NotificationPreference`, `Team`, `TeamMembership`, `TeamMembershipEvent`, `TaskAssignmentGroup`, `TeamMembershipSnapshot`, `Task`, `TaskAssignment`, `TaskSubmission`, `TaskLink`, `TaskActivity`, `Notification`, `MonthlyReportDelivery`, `PersonalTaskCategory`, `PersonalTask`, `PersonalTaskRecurrence`, `PersonalTaskOccurrence`, `PersonalTaskReminder`, `PersonalTaskActivity`, `EmployeeBreakSession`, `EmployeeAvailabilityEvent`, `Conversation`, `ConversationParticipant`, `Message`, `MessageReaction`, `MessageReceipt`, `MessageEditHistory`, `Meeting`, `MeetingParticipant`, `VoiceNote` *(metadata only)*, `VoiceNoteMarker`, `VoiceNoteTaskLink`, `VoiceNoteAuditEvent`.

---

## 4. Excluded Tables & Manual Review Reasons
| Model | Category | Reason |
|---|---|---|
| `RefreshToken`, `DeviceToken`, `PasswordResetToken`, `EmployeeInvitationToken` | `EXCLUDED_SECURITY` | Rotating token hashes, reset OTPs, and dev FCM device tokens must never transfer across environments. |
| `EmployeePresenceSession`, `EmployeeAvailability`, `ChatPresence` | `EXCLUDED_RUNTIME` | Ephemeral Socket.IO/heartbeat runtime presence state; `EmployeeAvailabilityEvent.presenceSessionId` is nulled during export to prevent dangling FKs. |
| `NotificationOutbox`, `MeetingReminder` | `EXCLUDED_TEMPORARY` | Worker delivery queues containing locks, attempt counts, and retry timers. |
| `BuzzerCall` | `MANUAL_REVIEW_REQUIRED` | 120s-TTL real-time cabin buzzer call logs requiring manual review before migration. |

---

## 5. CSV Naming Convention
Each included model maps to a predictable lowercase snake_case CSV named after its physical table name (respecting `@@map`): e.g. `User` -> `user.csv`, `TaskAssignmentGroup` -> `task_assignment_group.csv`, `VoiceNoteTaskLink` -> `voice_note_task_link.csv`. The exact mapping is recorded in `manifest.json`. Empty tables still produce a CSV file with their header row.

---

## 6. UUID & Foreign-Key Preservation
Primary keys (UUIDs, strings, composites), foreign keys, and join-table references are exported verbatim without generating replacement IDs.

---

## 7. Null Representation
Lossless round-trip encoding in `csvCodec.ts`:
- **SQL `NULL`**: empty CSV cell (`""`).
- **Empty string `""`**: encoded as `__TASKFLOW_EMPTY__`.
- **Literal `"__TASKFLOW_EMPTY__"` / `"__TASKFLOW_ESC__:"`**: escaped with `__TASKFLOW_ESC__:`.
- **Literal `"NULL"`**: exported unchanged (`NULL`) and never confused with SQL `NULL`.

---

## 8. Date & JSON Formats
- **DateTime**: Always serialized as ISO 8601 UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`). Validated strictly on import.
- **JSON / JSONB**: Serialized via `JSON.stringify`, preserving nested objects, arrays, and Unicode. JSON literal `null` serializes as `'null'` and stays distinct from SQL `NULL` (empty CSV cell). Malformed JSON rows fail validation cleanly.
- **PostgreSQL Arrays (`Int[]`, `String[]`)**: Serialized as JSON arrays (e.g. `[1,3,5]`).
- **Decimal / BigInt / Bytes**: Exact string / base-10 / `base64:<payload>` serialization without IEEE-754 coercion loss.

---

## 9. Dependency Ordering
`dependencyResolver.ts` runs Tarjan SCC cycle detection + Kahn's topological sort across all included foreign keys so parent rows (`User` -> `Team` -> `Task` -> `TaskAssignment` / `VoiceNote` -> `VoiceNoteTaskLink`) always import before dependent child rows. Each export bundle writes `dependency-order.json` and `dependency-order.md`.

---

## 10. Circular Relationship Handling
For nullable cyclic or self-referencing relations (`User.createdById -> User`, `Message.replyToMessageId -> Message`):
- **Phase A (Insert)**: Inserts records in batches inside a transaction with nullable cyclic foreign keys temporarily set to `NULL` while staging original FK values.
- **Phase B (Restore)**: Validates referenced parent PKs now exist and restores exact cyclic FKs via parameterized `UPDATE` inside the same transaction, rolling back cleanly if any restoration fails.
- Any unbreakable non-nullable cycle causes the dependency resolver to abort before writing.

---

## 11. Conflict Policies
Passed via `--conflict-policy <skip|fail|update>` (default: `skip`):
- **`skip`** *(default)*: Preserves existing target rows; skips duplicate PKs and unique collisions (`conflicts.csv`, `skipped-rows.csv`). Downstream children still link cleanly to skipped PK matches; children whose parent was skipped due to a secondary unique collision on a *different* PK report missing foreign keys.
- **`fail`**: Aborts transaction cleanly on the first validation, missing-FK, or conflict error.
- **`update`**: Updates **only** fields listed in `TRANSFER_MODEL_MANIFEST[model].mutableUpdateAllowlist`. Never overwrites `passwordHash`, primary keys, tokens, or excluded fields.

---

## 12. Dry-Run Behaviour
Running `db:transfer:import` without `--apply` (or with `--dry-run`) executes read-only `SELECT` checks only (never runs `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, or DDL). It verifies `manifest.json`, `checksums.sha256`, rejects unexpected CSVs, checks row validation, PK/unique conflicts, missing foreign keys, deferred cycle restoration, and writes a complete report bundle under `database-transfers/import-reports/`.

---

## 13. Non-Production Import Instructions
1. Export source database:
   ```bash
   cd backend
   npm run db:transfer:export -- --output ./database-transfers/dev-export
   ```
2. Verify export bundle:
   ```bash
   npm run db:transfer:inspect -- --input ./database-transfers/dev-export
   ```
3. Run dry-run against target (`TASKFLOW_IMPORT_DATABASE_URL` set in environment):
   ```bash
   npm run db:transfer:import -- --input ./database-transfers/dev-export --dry-run
   ```
4. Apply to non-production target (`TASKFLOW_DATABASE_ENV=development` or `test`):
   ```bash
   npm run db:transfer:import -- --input ./database-transfers/dev-export --apply --conflict-policy skip
   ```

---

## 14. Guarded Production Import Instructions
> **Safety Notice**: Production writes require explicit multi-layer operator confirmation and are disabled by default. Never run against production without a verified backup.

Set target environment explicitly:
```bash
export TASKFLOW_DATABASE_ENV=production
export TASKFLOW_IMPORT_DATABASE_URL="<target-postgres-connection-url>"
```
Run dry-run first, inspect `summary.md` & diagnostic CSVs, then apply only with all 5 safeguards:
```bash
npm run db:transfer:import -- \
  --input ./database-transfers/dev-export \
  --apply \
  --conflict-policy skip \
  --target-production \
  --confirm-target-db "<exact_logical_database_name>" \
  --acknowledge-backup \
  --confirm-production-import "I HAVE REVIEWED THE PRODUCTION IMPORT"
```
Mismatch between `TASKFLOW_DATABASE_ENV` and `--target-production`, missing backup acknowledgement, wrong DB name, or wrong confirmation phrase aborts immediately with zero writes.

---

## 15. External Audio/File Migration Requirements
- `VoiceNote` CSV exports metadata only (never copies audio bytes or signed URLs).
- `storage-manifest.json` lists every `VoiceNote` storage key (`VOICE_STORAGE_PROVIDER` / safe local directory label) and source disk existence (`EXISTS_ON_DISK` vs `MISSING_ON_DISK`).
- Transfer the private storage directory (`VOICE_STORAGE_LOCAL_DIR`) separately to the target host using your ops transfer/backup procedure before expecting Voice Note playback to succeed.

---

## 16. Backup & Rollback Recommendations
- Always take a verified snapshot/backup of the target database before running `--apply`.
- Use `--conflict-policy skip` first so pre-existing target records are untouched.
- Review `database-transfers/import-reports/import-*/summary.md` after every run.

---

## 17. Environment Variables
| Variable | Purpose |
|---|---|
| `TASKFLOW_EXPORT_DATABASE_URL` | Source PostgreSQL connection string for `export` (falls back to `DATABASE_URL`). |
| `TASKFLOW_IMPORT_DATABASE_URL` | Target PostgreSQL connection string for `import` (must differ from source). |
| `TASKFLOW_DATABASE_ENV` | Target environment marker (`development`, `staging`, `test`, `production`). |
| `TASKFLOW_TRANSFER_BATCH_SIZE` | CSV export/import batch size (`1..10000`, default `500`). |

---

## 18. Troubleshooting
- **Unclassified Prisma model error**: Update `TRANSFER_MODEL_MANIFEST` in `backend/scripts/database-transfer/transfer-manifest.ts`.
- **Checksum mismatch**: Do not edit exported CSVs manually; re-run `db:transfer:export`.
- **Same-database error**: Ensure `TASKFLOW_EXPORT_DATABASE_URL` and `TASKFLOW_IMPORT_DATABASE_URL` point to distinct databases.
- **Voice Note audio missing after import**: Sync `VOICE_STORAGE_LOCAL_DIR` audio files separately per `storage-manifest.json`.

---

## 19. Limitations
- SQL `CHECK` constraints (e.g., `Message` type/content checks) remain enforced by PostgreSQL at insert time and cause failing rows to abort their batch cleanly.
- No automated cloud S3 binary copy is included in this utility.
- Multi-table cycles without at least one nullable FK cannot be broken and abort safely before writes.
