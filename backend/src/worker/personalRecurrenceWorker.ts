import { PersonalTaskRecurrence } from '@prisma/client';
import { prisma } from '../database/prisma';
import { generateOccurrencesForRecurrenceTx } from '../modules/personalTasks/recurrence.service';
import { logger } from '../utils/logger';

export interface PersonalRecurrenceCycleResult {
  claimedRecurrences: number;
  createdOccurrences: number;
  errors: number;
}

export async function runPersonalRecurrenceCycle(
  options: {
    defaultHorizonDays?: number;
    batchSize?: number;
    now?: Date;
  } = {},
): Promise<PersonalRecurrenceCycleResult> {
  const now = options.now ?? new Date();
  const defaultHorizonDays = options.defaultHorizonDays ?? 30;
  const batchSize = options.batchSize ?? 25;
  const lookaheadCutoff = new Date(now.getTime() + defaultHorizonDays * 24 * 60 * 60 * 1000);

  let createdOccurrences = 0;
  let errors = 0;

  // Claim due recurrences inside a single atomic transaction with FOR UPDATE SKIP LOCKED
  // so concurrent worker instances never generate overlapping occurrence batches.
  const outcome = await prisma.$transaction(async tx => {
    const claimed = await tx.$queryRaw<PersonalTaskRecurrence[]>`
      SELECT r.*
      FROM "PersonalTaskRecurrence" r
      INNER JOIN "PersonalTask" pt ON pt."id" = r."personalTaskId"
      INNER JOIN "User" u ON u."id" = r."ownerId"
      WHERE r."isActive" = true
        AND u."isActive" = true
        AND pt."status" IN ('NOT_STARTED', 'IN_PROGRESS')
        AND (
          r."lastGeneratedAt" IS NULL
          OR r."nextOccurrenceAt" IS NULL
          OR r."nextOccurrenceAt" <= ${lookaheadCutoff}
        )
        AND (r."endDate" IS NULL OR r."endDate" >= r."startDate")
      ORDER BY r."nextOccurrenceAt" ASC NULLS FIRST
      LIMIT ${batchSize}
      FOR UPDATE OF r SKIP LOCKED;
    `;

    for (const rec of claimed) {
      try {
        const res = await generateOccurrencesForRecurrenceTx(tx, rec, {
          now,
          horizonDays: rec.horizonDays || defaultHorizonDays,
        });
        createdOccurrences += res.createdCount;
      } catch (err) {
        errors += 1;
        logger.error(
          { err, recurrenceId: rec.id, ownerId: rec.ownerId },
          'Failed to generate occurrences for personal recurrence',
        );
      }
    }

    return claimed.length;
  });

  if (outcome > 0 || errors > 0) {
    logger.info(
      {
        claimedRecurrences: outcome,
        createdOccurrences,
        errors,
      },
      'Completed personal recurrence generation cycle',
    );
  }

  return {
    claimedRecurrences: outcome,
    createdOccurrences,
    errors,
  };
}
