import {
  MonthlyRecurrenceRule,
  PersonalOccurrenceStatus,
  PersonalReminderOffsetType,
  PersonalReminderStatus,
  PersonalTaskActivityType,
  PersonalTaskRecurrence,
  PersonalTaskStatus,
  Prisma,
} from '@prisma/client';
import { prisma } from '../../database/prisma';
import { AppError } from '../../utils/errors';
import {
  CreateRecurrenceInput,
  CreateReminderInput,
  ListOccurrencesQuery,
  ReminderConfigInput,
  RescheduleOccurrenceInput,
  SnoozeReminderInput,
  UpdateRecurrenceInput,
  UpdateReminderInput,
} from './personalTasks.schema';
import {
  computeOffsetMinutes,
  computeReminderTimestamp,
  generateOccurrenceSlots,
  getZonedDateParts,
  isValidIanaTimeZone,
} from './recurrenceEngine';

const MAX_ACTIVE_REMINDERS_PER_OCCURRENCE = 5;
const MAX_REMINDER_FUTURE_MS = 2 * 365 * 24 * 60 * 60 * 1000;
const MAX_REMINDER_PAST_MS = 365 * 24 * 60 * 60 * 1000;

export const occurrenceInclude = {
  personalTask: {
    select: {
      id: true,
      title: true,
      description: true,
      priority: true,
      status: true,
      estimatedDurationMinutes: true,
      category: {
        select: {
          id: true,
          name: true,
          color: true,
          icon: true,
          isDefault: true,
        },
      },
    },
  },
  recurrence: {
    select: {
      id: true,
      frequency: true,
      interval: true,
      weekdays: true,
      dayOfMonth: true,
      monthlyRule: true,
      customUnit: true,
      timeOfDayMinutes: true,
      timezone: true,
      isActive: true,
      startDate: true,
      endDate: true,
      nextOccurrenceAt: true,
    },
  },
  reminders: {
    orderBy: { reminderAt: 'asc' as const },
  },
} satisfies Prisma.PersonalTaskOccurrenceInclude;

type OccurrenceWithRelations = Prisma.PersonalTaskOccurrenceGetPayload<{
  include: typeof occurrenceInclude;
}>;

export function parseDefaultReminderOffsets(
  raw: Prisma.JsonValue | null | undefined,
): ReminderConfigInput[] {
  if (!Array.isArray(raw)) return [];
  const parsed: ReminderConfigInput[] = [];
  for (const item of raw) {
    if (item && typeof item === 'object' && 'offsetType' in item) {
      const obj = item as { offsetType?: unknown; customReminderAt?: unknown };
      if (
        typeof obj.offsetType === 'string' &&
        obj.offsetType in PersonalReminderOffsetType
      ) {
        parsed.push({
          offsetType: obj.offsetType as PersonalReminderOffsetType,
          ...(typeof obj.customReminderAt === 'string'
            ? { customReminderAt: obj.customReminderAt }
            : {}),
        });
      }
    }
  }
  return parsed;
}

export function serializeRecurrence(rec: PersonalTaskRecurrence) {
  return {
    id: rec.id,
    personalTaskId: rec.personalTaskId,
    frequency: rec.frequency,
    interval: rec.interval,
    weekdays: rec.weekdays,
    dayOfMonth: rec.dayOfMonth ?? null,
    monthlyRule: rec.monthlyRule,
    customUnit: rec.customUnit ?? null,
    timeOfDayMinutes: rec.timeOfDayMinutes,
    durationMinutes: rec.durationMinutes ?? null,
    startDate: rec.startDate.toISOString(),
    endDate: rec.endDate ? rec.endDate.toISOString() : null,
    timezone: rec.timezone,
    horizonDays: rec.horizonDays,
    isActive: rec.isActive,
    pausedAt: rec.pausedAt ? rec.pausedAt.toISOString() : null,
    lastGeneratedAt: rec.lastGeneratedAt ? rec.lastGeneratedAt.toISOString() : null,
    nextOccurrenceAt: rec.nextOccurrenceAt ? rec.nextOccurrenceAt.toISOString() : null,
    defaultReminders: parseDefaultReminderOffsets(rec.defaultReminderOffsets),
    createdAt: rec.createdAt.toISOString(),
    updatedAt: rec.updatedAt.toISOString(),
  };
}

export function serializeReminder(rem: {
  id: string;
  occurrenceId: string;
  offsetType: PersonalReminderOffsetType;
  offsetMinutes: number | null;
  reminderAt: Date;
  status: PersonalReminderStatus;
  snoozedUntil: Date | null;
  localScheduledAt: Date | null;
  attempts: number;
  maxAttempts: number;
  deliveredAt: Date | null;
  dismissedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: rem.id,
    occurrenceId: rem.occurrenceId,
    offsetType: rem.offsetType,
    offsetMinutes: rem.offsetMinutes,
    reminderAt: rem.reminderAt.toISOString(),
    effectiveReminderAt: (
      rem.status === 'SNOOZED' && rem.snoozedUntil ? rem.snoozedUntil : rem.reminderAt
    ).toISOString(),
    status: rem.status,
    snoozedUntil: rem.snoozedUntil ? rem.snoozedUntil.toISOString() : null,
    localScheduledAt: rem.localScheduledAt ? rem.localScheduledAt.toISOString() : null,
    attempts: rem.attempts,
    maxAttempts: rem.maxAttempts,
    deliveredAt: rem.deliveredAt ? rem.deliveredAt.toISOString() : null,
    dismissedAt: rem.dismissedAt ? rem.dismissedAt.toISOString() : null,
    createdAt: rem.createdAt.toISOString(),
    updatedAt: rem.updatedAt.toISOString(),
  };
}

export function computeIsOccurrenceMissed(
  occ: { status: PersonalOccurrenceStatus; scheduledFor: Date; dueAt: Date | null },
  now: Date = new Date(),
): boolean {
  if (occ.status !== 'PENDING' && occ.status !== 'IN_PROGRESS') return false;
  const deadline = occ.dueAt ?? occ.scheduledFor;
  return deadline.getTime() < now.getTime();
}

export function serializeOccurrence(
  occ: OccurrenceWithRelations,
  now: Date = new Date(),
) {
  return {
    id: occ.id,
    personalTaskId: occ.personalTaskId,
    recurrenceId: occ.recurrenceId ?? null,
    scheduledFor: occ.scheduledFor.toISOString(),
    dueAt: occ.dueAt ? occ.dueAt.toISOString() : null,
    status: occ.status,
    isMissed: computeIsOccurrenceMissed(occ, now),
    isCustomized: occ.isCustomized,
    title: occ.titleOverride ?? occ.personalTask.title,
    description:
      occ.descriptionOverride !== null
        ? occ.descriptionOverride
        : (occ.personalTask.description ?? null),
    priority: occ.priorityOverride ?? occ.personalTask.priority,
    category: occ.personalTask.category,
    estimatedDurationMinutes: occ.personalTask.estimatedDurationMinutes ?? null,
    completedAt: occ.completedAt ? occ.completedAt.toISOString() : null,
    skippedAt: occ.skippedAt ? occ.skippedAt.toISOString() : null,
    cancelledAt: occ.cancelledAt ? occ.cancelledAt.toISOString() : null,
    notes: occ.notes ?? null,
    recurrence: occ.recurrence
      ? {
          id: occ.recurrence.id,
          frequency: occ.recurrence.frequency,
          interval: occ.recurrence.interval,
          weekdays: occ.recurrence.weekdays,
          dayOfMonth: occ.recurrence.dayOfMonth,
          monthlyRule: occ.recurrence.monthlyRule,
          customUnit: occ.recurrence.customUnit,
          timeOfDayMinutes: occ.recurrence.timeOfDayMinutes,
          timezone: occ.recurrence.timezone,
          isActive: occ.recurrence.isActive,
          startDate: occ.recurrence.startDate.toISOString(),
          endDate: occ.recurrence.endDate ? occ.recurrence.endDate.toISOString() : null,
          nextOccurrenceAt: occ.recurrence.nextOccurrenceAt
            ? occ.recurrence.nextOccurrenceAt.toISOString()
            : null,
        }
      : null,
    reminders: occ.reminders.map(serializeReminder),
    createdAt: occ.createdAt.toISOString(),
    updatedAt: occ.updatedAt.toISOString(),
  };
}

async function assertOwnedPersonalTaskTx(
  tx: Prisma.TransactionClient | typeof prisma,
  taskId: string,
  ownerId: string,
) {
  const task = await tx.personalTask.findUnique({
    where: { id: taskId },
    include: { recurrence: true },
  });
  if (!task) {
    throw new AppError(404, 'NOT_FOUND', 'Personal task not found');
  }
  if (task.ownerId !== ownerId) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You do not have permission to access this personal task',
    );
  }
  return task;
}

async function assertOwnedOccurrenceTx(
  tx: Prisma.TransactionClient | typeof prisma,
  occurrenceId: string,
  ownerId: string,
) {
  const occ = await tx.personalTaskOccurrence.findUnique({
    where: { id: occurrenceId },
    include: occurrenceInclude,
  });
  if (!occ) {
    throw new AppError(404, 'NOT_FOUND', 'Personal task occurrence not found');
  }
  if (occ.ownerId !== ownerId) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You do not have permission to access this task occurrence',
    );
  }
  return occ;
}

async function assertOwnedReminderTx(
  tx: Prisma.TransactionClient | typeof prisma,
  reminderId: string,
  ownerId: string,
) {
  const rem = await tx.personalTaskReminder.findUnique({
    where: { id: reminderId },
    include: { occurrence: true },
  });
  if (!rem) {
    throw new AppError(404, 'NOT_FOUND', 'Personal task reminder not found');
  }
  if (rem.ownerId !== ownerId) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You do not have permission to access this reminder',
    );
  }
  return rem;
}

function validateReminderWindow(reminderAt: Date, now: Date): void {
  if (Number.isNaN(reminderAt.getTime())) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid reminder timestamp');
  }
  if (reminderAt.getTime() > now.getTime() + MAX_REMINDER_FUTURE_MS) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Reminder time cannot be more than 2 years in the future',
    );
  }
  if (reminderAt.getTime() < now.getTime() - MAX_REMINDER_PAST_MS) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Reminder time cannot be more than 1 year in the past',
    );
  }
}

export async function generateOccurrencesForRecurrenceTx(
  tx: Prisma.TransactionClient,
  recurrence: PersonalTaskRecurrence,
  options: {
    now?: Date;
    minScheduledFor?: Date;
    horizonDays?: number;
  } = {},
): Promise<{ createdCount: number; nextOccurrenceAt: Date | null }> {
  if (!recurrence.isActive) {
    return { createdCount: 0, nextOccurrenceAt: recurrence.nextOccurrenceAt };
  }

  const now = options.now ?? new Date();
  const horizonDays = options.horizonDays ?? recurrence.horizonDays ?? 30;
  const windowEnd = new Date(now.getTime() + horizonDays * 24 * 60 * 60 * 1000);

  const slots = generateOccurrenceSlots(
    {
      frequency: recurrence.frequency,
      interval: recurrence.interval,
      weekdays: recurrence.weekdays,
      dayOfMonth: recurrence.dayOfMonth,
      monthlyRule: recurrence.monthlyRule,
      customUnit: recurrence.customUnit,
      timeOfDayMinutes: recurrence.timeOfDayMinutes,
      durationMinutes: recurrence.durationMinutes,
      startDate: recurrence.startDate,
      endDate: recurrence.endDate,
      timezone: recurrence.timezone,
    },
    {
      windowEnd,
      minScheduledFor: options.minScheduledFor,
    },
  );

  let createdCount = 0;
  if (slots.length > 0) {
    const insertRes = await tx.personalTaskOccurrence.createMany({
      data: slots.map(slot => ({
        personalTaskId: recurrence.personalTaskId,
        ownerId: recurrence.ownerId,
        recurrenceId: recurrence.id,
        scheduledFor: slot.scheduledFor,
        dueAt: slot.dueAt,
        status: PersonalOccurrenceStatus.PENDING,
      })),
      skipDuplicates: true,
    });
    createdCount = insertRes.count;

    // Attach default reminders ONLY if user explicitly configured defaultReminderOffsets
    const defaultOffsets = parseDefaultReminderOffsets(
      recurrence.defaultReminderOffsets,
    );
    if (defaultOffsets.length > 0) {
      const targetOccurrences = await tx.personalTaskOccurrence.findMany({
        where: {
          recurrenceId: recurrence.id,
          status: { in: [PersonalOccurrenceStatus.PENDING, PersonalOccurrenceStatus.IN_PROGRESS] },
          scheduledFor: { gte: options.minScheduledFor ?? recurrence.startDate, lte: windowEnd },
        },
        select: { id: true, scheduledFor: true },
      });

      const reminderRows: Prisma.PersonalTaskReminderCreateManyInput[] = [];
      for (const occ of targetOccurrences) {
        if (occ.scheduledFor.getTime() < now.getTime() - 60_000) {
          // Do not generate stale reminders for already-past catch-up slots
          continue;
        }
        for (const cfg of defaultOffsets.slice(0, MAX_ACTIVE_REMINDERS_PER_OCCURRENCE)) {
          if (cfg.offsetType === PersonalReminderOffsetType.CUSTOM) {
            continue;
          }
          const reminderAt = computeReminderTimestamp(occ.scheduledFor, cfg.offsetType);
          if (reminderAt.getTime() < now.getTime() - 60_000) {
            continue;
          }
          reminderRows.push({
            occurrenceId: occ.id,
            ownerId: recurrence.ownerId,
            offsetType: cfg.offsetType,
            offsetMinutes: computeOffsetMinutes(cfg.offsetType),
            reminderAt,
            status: PersonalReminderStatus.PENDING,
          });
        }
      }
      if (reminderRows.length > 0) {
        await tx.personalTaskReminder.createMany({
          data: reminderRows,
          skipDuplicates: true,
        });
      }
    }
  }

  // Determine next future pending occurrence or next rule slot past windowEnd
  const nextPending = await tx.personalTaskOccurrence.findFirst({
    where: {
      recurrenceId: recurrence.id,
      status: { in: [PersonalOccurrenceStatus.PENDING, PersonalOccurrenceStatus.IN_PROGRESS] },
      scheduledFor: { gte: now },
    },
    orderBy: { scheduledFor: 'asc' },
    select: { scheduledFor: true },
  });

  let nextOccurrenceAt: Date | null = nextPending?.scheduledFor ?? null;
  if (!nextOccurrenceAt) {
    const afterWindowEnd = new Date(windowEnd.getTime() + 90 * 24 * 60 * 60 * 1000);
    const futureSlots = generateOccurrenceSlots(
      {
        frequency: recurrence.frequency,
        interval: recurrence.interval,
        weekdays: recurrence.weekdays,
        dayOfMonth: recurrence.dayOfMonth,
        monthlyRule: recurrence.monthlyRule,
        customUnit: recurrence.customUnit,
        timeOfDayMinutes: recurrence.timeOfDayMinutes,
        durationMinutes: recurrence.durationMinutes,
        startDate: recurrence.startDate,
        endDate: recurrence.endDate,
        timezone: recurrence.timezone,
      },
      {
        windowEnd: afterWindowEnd,
        minScheduledFor: new Date(Math.max(now.getTime(), windowEnd.getTime() + 1000)),
        maxCount: 1,
      },
    );
    nextOccurrenceAt = futureSlots[0]?.scheduledFor ?? null;
  }

  await tx.personalTaskRecurrence.update({
    where: { id: recurrence.id },
    data: {
      lastGeneratedAt: now,
      nextOccurrenceAt,
    },
  });

  return { createdCount, nextOccurrenceAt };
}

export async function createRecurrenceForTask(
  ownerId: string,
  taskId: string,
  input: CreateRecurrenceInput,
) {
  const now = new Date();
  const result = await prisma.$transaction(async tx => {
    const task = await assertOwnedPersonalTaskTx(tx, taskId, ownerId);

    if (task.recurrence) {
      throw new AppError(
        409,
        'CONFLICT',
        'This personal task already has a recurrence schedule. Use PATCH to update it.',
      );
    }

    if (task.status === PersonalTaskStatus.CANCELLED) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Cannot attach a recurrence schedule to a cancelled task',
      );
    }

    const tz = isValidIanaTimeZone(input.timezone) ? input.timezone : 'UTC';
    const startDate = new Date(input.startDate);
    const endDate = input.endDate ? new Date(input.endDate) : null;
    const startParts = getZonedDateParts(startDate, tz);
    const weekdays =
      input.frequency === 'WEEKLY'
        ? Array.from(new Set(input.weekdays)).sort((a, b) => a - b)
        : input.weekdays;
    const dayOfMonth =
      input.frequency === 'MONTHLY'
        ? (input.dayOfMonth ?? startParts.day)
        : (input.dayOfMonth ?? null);

    const created = await tx.personalTaskRecurrence.create({
      data: {
        personalTaskId: task.id,
        ownerId,
        frequency: input.frequency,
        interval: input.interval,
        weekdays,
        dayOfMonth,
        monthlyRule: input.monthlyRule ?? MonthlyRecurrenceRule.CLAMP_TO_MONTH_END,
        customUnit: input.customUnit ?? null,
        timeOfDayMinutes: input.timeOfDayMinutes,
        durationMinutes: input.durationMinutes ?? task.estimatedDurationMinutes ?? null,
        startDate,
        endDate,
        timezone: tz,
        horizonDays: input.horizonDays,
        defaultReminderOffsets: input.defaultReminders as unknown as Prisma.InputJsonValue,
        isActive: true,
      },
    });

    const gen = await generateOccurrencesForRecurrenceTx(tx, created, { now });

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: task.id,
        userId: ownerId,
        activityType: PersonalTaskActivityType.RECURRENCE_CREATED,
        newValues: {
          frequency: created.frequency,
          interval: created.interval,
          timezone: created.timezone,
          generatedOccurrences: gen.createdCount,
        },
      },
    });

    const freshRecurrence = await tx.personalTaskRecurrence.findUniqueOrThrow({
      where: { id: created.id },
    });
    return {
      recurrence: freshRecurrence,
      generatedOccurrences: gen.createdCount,
    };
  });

  return {
    recurrence: serializeRecurrence(result.recurrence),
    generatedOccurrences: result.generatedOccurrences,
  };
}

export async function getRecurrenceForTask(ownerId: string, taskId: string) {
  const task = await assertOwnedPersonalTaskTx(prisma, taskId, ownerId);
  if (!task.recurrence) {
    throw new AppError(404, 'NOT_FOUND', 'No recurrence configured for this task');
  }
  const occurrences = await prisma.personalTaskOccurrence.findMany({
    where: { personalTaskId: task.id, ownerId },
    include: occurrenceInclude,
    orderBy: { scheduledFor: 'asc' },
    take: 30,
  });
  return {
    recurrence: serializeRecurrence(task.recurrence),
    occurrences: occurrences.map(o => serializeOccurrence(o)),
  };
}

export async function updateRecurrenceForTask(
  ownerId: string,
  taskId: string,
  input: UpdateRecurrenceInput,
) {
  const now = new Date();
  const result = await prisma.$transaction(async tx => {
    const task = await assertOwnedPersonalTaskTx(tx, taskId, ownerId);
    const existing = task.recurrence;
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'No recurrence configured for this task');
    }

    let effectiveFrom = now;
    if (input.scope === 'THIS_AND_FUTURE' && input.effectiveFromOccurrenceId) {
      const targetOcc = await tx.personalTaskOccurrence.findUnique({
        where: { id: input.effectiveFromOccurrenceId },
      });
      if (!targetOcc || targetOcc.personalTaskId !== task.id || targetOcc.ownerId !== ownerId) {
        throw new AppError(404, 'NOT_FOUND', 'Reference occurrence not found for this task');
      }
      effectiveFrom = targetOcc.scheduledFor;
    }

    const nextFreq = input.frequency ?? existing.frequency;
    const nextTz =
      input.timezone !== undefined
        ? isValidIanaTimeZone(input.timezone)
          ? input.timezone
          : 'UTC'
        : existing.timezone;
    const nextStartDate =
      input.startDate !== undefined ? new Date(input.startDate) : existing.startDate;
    const nextEndDate =
      input.endDate === undefined
        ? existing.endDate
        : input.endDate === null
          ? null
          : new Date(input.endDate);

    if (nextEndDate && nextEndDate.getTime() < nextStartDate.getTime()) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Recurrence endDate cannot be earlier than startDate',
      );
    }

    const nextWeekdays =
      input.weekdays !== undefined
        ? Array.from(new Set(input.weekdays)).sort((a, b) => a - b)
        : existing.weekdays;
    const nextCustomUnit =
      input.customUnit !== undefined ? input.customUnit : existing.customUnit;
    if (nextFreq === 'CUSTOM' && !nextCustomUnit) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'customUnit is required when frequency is CUSTOM',
      );
    }
    if (nextFreq === 'WEEKLY' && nextWeekdays.length === 0) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'At least one weekday is required for weekly recurrence',
      );
    }

    // Update parent task metadata if provided
    if (
      input.title !== undefined ||
      input.description !== undefined ||
      input.priority !== undefined
    ) {
      await tx.personalTask.update({
        where: { id: task.id },
        data: {
          ...(input.title !== undefined ? { title: input.title.trim() } : {}),
          ...(input.description !== undefined
            ? { description: input.description?.trim() || null }
            : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
        },
      });
    }

    // Preserve completed/skipped/cancelled & past/customized occurrences!
    // Remove only un-customized PENDING occurrences strictly in the affected future scope.
    const futureCutoff =
      input.scope === 'THIS_AND_FUTURE'
        ? new Date(Math.max(effectiveFrom.getTime(), now.getTime() - 1000))
        : now;

    await tx.personalTaskOccurrence.deleteMany({
      where: {
        recurrenceId: existing.id,
        status: PersonalOccurrenceStatus.PENDING,
        isCustomized: false,
        scheduledFor: { gte: futureCutoff },
      },
    });

    const updatedRec = await tx.personalTaskRecurrence.update({
      where: { id: existing.id },
      data: {
        frequency: nextFreq,
        interval: input.interval ?? existing.interval,
        weekdays: nextWeekdays,
        dayOfMonth:
          input.dayOfMonth !== undefined ? input.dayOfMonth : existing.dayOfMonth,
        monthlyRule: input.monthlyRule ?? existing.monthlyRule,
        customUnit: nextCustomUnit,
        timeOfDayMinutes: input.timeOfDayMinutes ?? existing.timeOfDayMinutes,
        durationMinutes:
          input.durationMinutes !== undefined
            ? input.durationMinutes
            : existing.durationMinutes,
        startDate: nextStartDate,
        endDate: nextEndDate,
        timezone: nextTz,
        horizonDays: input.horizonDays ?? existing.horizonDays,
        ...(input.defaultReminders !== undefined
          ? {
              defaultReminderOffsets: input.defaultReminders as unknown as Prisma.InputJsonValue,
            }
          : {}),
      },
    });

    let generatedOccurrences = 0;
    if (updatedRec.isActive) {
      const gen = await generateOccurrencesForRecurrenceTx(tx, updatedRec, {
        now,
        minScheduledFor: futureCutoff,
      });
      generatedOccurrences = gen.createdCount;
    }

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: task.id,
        userId: ownerId,
        activityType: PersonalTaskActivityType.RECURRENCE_UPDATED,
        previousValues: {
          frequency: existing.frequency,
          interval: existing.interval,
          timeOfDayMinutes: existing.timeOfDayMinutes,
        },
        newValues: {
          scope: input.scope,
          frequency: updatedRec.frequency,
          interval: updatedRec.interval,
          timeOfDayMinutes: updatedRec.timeOfDayMinutes,
          generatedOccurrences,
        },
      },
    });

    const finalRec = await tx.personalTaskRecurrence.findUniqueOrThrow({
      where: { id: existing.id },
    });
    return { recurrence: finalRec, generatedOccurrences };
  });

  return {
    recurrence: serializeRecurrence(result.recurrence),
    generatedOccurrences: result.generatedOccurrences,
  };
}

export async function pauseRecurrenceForTask(ownerId: string, taskId: string) {
  const now = new Date();
  const rec = await prisma.$transaction(async tx => {
    const task = await assertOwnedPersonalTaskTx(tx, taskId, ownerId);
    if (!task.recurrence) {
      throw new AppError(404, 'NOT_FOUND', 'No recurrence configured for this task');
    }
    if (!task.recurrence.isActive) {
      return task.recurrence;
    }

    const updated = await tx.personalTaskRecurrence.update({
      where: { id: task.recurrence.id },
      data: {
        isActive: false,
        pausedAt: now,
      },
    });

    // Cancel future un-delivered reminders for future pending occurrences so paused tasks never fire alerts
    await tx.personalTaskReminder.updateMany({
      where: {
        ownerId,
        status: {
          in: [
            PersonalReminderStatus.PENDING,
            PersonalReminderStatus.SNOOZED,
            PersonalReminderStatus.FAILED,
          ],
        },
        occurrence: {
          recurrenceId: updated.id,
          status: PersonalOccurrenceStatus.PENDING,
          scheduledFor: { gt: now },
        },
      },
      data: {
        status: PersonalReminderStatus.CANCELLED,
      },
    });

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: task.id,
        userId: ownerId,
        activityType: PersonalTaskActivityType.RECURRENCE_PAUSED,
        newValues: { pausedAt: now.toISOString() },
      },
    });

    return updated;
  });

  return { recurrence: serializeRecurrence(rec) };
}

export async function resumeRecurrenceForTask(ownerId: string, taskId: string) {
  const now = new Date();
  const result = await prisma.$transaction(async tx => {
    const task = await assertOwnedPersonalTaskTx(tx, taskId, ownerId);
    if (!task.recurrence) {
      throw new AppError(404, 'NOT_FOUND', 'No recurrence configured for this task');
    }

    const activated = await tx.personalTaskRecurrence.update({
      where: { id: task.recurrence.id },
      data: {
        isActive: true,
        pausedAt: null,
      },
    });

    // Reactivate future cancelled reminders whose reminderAt is still in the future
    await tx.personalTaskReminder.updateMany({
      where: {
        ownerId,
        status: PersonalReminderStatus.CANCELLED,
        reminderAt: { gt: now },
        occurrence: {
          recurrenceId: activated.id,
          status: { in: [PersonalOccurrenceStatus.PENDING, PersonalOccurrenceStatus.IN_PROGRESS] },
        },
      },
      data: {
        status: PersonalReminderStatus.PENDING,
        attempts: 0,
        nextRetryAt: null,
        lastError: null,
      },
    });

    const gen = await generateOccurrencesForRecurrenceTx(tx, activated, { now });

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: task.id,
        userId: ownerId,
        activityType: PersonalTaskActivityType.RECURRENCE_RESUMED,
        newValues: { resumedAt: now.toISOString(), generatedOccurrences: gen.createdCount },
      },
    });

    const fresh = await tx.personalTaskRecurrence.findUniqueOrThrow({
      where: { id: activated.id },
    });
    return { recurrence: fresh, generatedOccurrences: gen.createdCount };
  });

  return {
    recurrence: serializeRecurrence(result.recurrence),
    generatedOccurrences: result.generatedOccurrences,
  };
}

export async function deleteRecurrenceForTask(ownerId: string, taskId: string) {
  const now = new Date();
  await prisma.$transaction(async tx => {
    const task = await assertOwnedPersonalTaskTx(tx, taskId, ownerId);
    if (!task.recurrence) {
      throw new AppError(404, 'NOT_FOUND', 'No recurrence configured for this task');
    }

    const recId = task.recurrence.id;

    // Remove only future uncompleted PENDING occurrences (> now); keep all completed/skipped/historical records
    await tx.personalTaskOccurrence.deleteMany({
      where: {
        recurrenceId: recId,
        status: PersonalOccurrenceStatus.PENDING,
        scheduledFor: { gt: now },
      },
    });

    // Cancel any active reminders on remaining occurrences belonging to this recurrence
    await tx.personalTaskReminder.updateMany({
      where: {
        ownerId,
        status: {
          in: [
            PersonalReminderStatus.PENDING,
            PersonalReminderStatus.SNOOZED,
            PersonalReminderStatus.FAILED,
          ],
        },
        occurrence: { recurrenceId: recId },
      },
      data: { status: PersonalReminderStatus.CANCELLED },
    });

    await tx.personalTaskRecurrence.delete({
      where: { id: recId },
    });

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: task.id,
        userId: ownerId,
        activityType: PersonalTaskActivityType.RECURRENCE_STOPPED,
        previousValues: { frequency: task.recurrence.frequency },
      },
    });
  });

  return { stopped: true, historicalOccurrencesPreserved: true };
}

export async function listOccurrences(
  ownerId: string,
  query: ListOccurrencesQuery,
) {
  const now = new Date();
  const offsetMs = (query.timezoneOffsetMinutes ?? 0) * 60_000;
  const shifted = new Date(now.getTime() - offsetMs);
  const startOfDay = new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), 0, 0, 0, 0) +
      offsetMs,
  );
  const endOfDay = new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
      23,
      59,
      59,
      999,
    ) + offsetMs,
  );
  const dueSoonEnd = new Date(now.getTime() + 48 * 60 * 60 * 1000);

  const where: Prisma.PersonalTaskOccurrenceWhereInput = { ownerId };
  if (query.taskId) {
    await assertOwnedPersonalTaskTx(prisma, query.taskId, ownerId);
    where.personalTaskId = query.taskId;
  }

  if (query.status) {
    where.status = query.status;
  } else {
    switch (query.view) {
      case 'today':
        where.status = { in: ['PENDING', 'IN_PROGRESS'] };
        where.scheduledFor = { gte: startOfDay, lte: endOfDay };
        break;
      case 'upcoming':
        where.status = { in: ['PENDING', 'IN_PROGRESS'] };
        where.scheduledFor = { gt: endOfDay };
        break;
      case 'due_soon':
        where.status = { in: ['PENDING', 'IN_PROGRESS'] };
        where.scheduledFor = { gte: now, lte: dueSoonEnd };
        break;
      case 'missed':
        where.status = { in: ['PENDING', 'IN_PROGRESS'] };
        where.OR = [
          { dueAt: { lt: now } },
          { dueAt: null, scheduledFor: { lt: now } },
        ];
        break;
      case 'completed':
        where.status = PersonalOccurrenceStatus.COMPLETED;
        break;
      case 'history':
        where.OR = [
          { status: { in: ['COMPLETED', 'SKIPPED', 'CANCELLED'] } },
          { scheduledFor: { lt: startOfDay } },
        ];
        break;
      case 'all':
      default:
        break;
    }
  }

  if (query.from || query.to) {
    const existingRange =
      typeof where.scheduledFor === 'object' && where.scheduledFor !== null
        ? (where.scheduledFor as Prisma.DateTimeFilter<'PersonalTaskOccurrence'>)
        : {};
    where.scheduledFor = {
      ...existingRange,
      ...(query.from ? { gte: new Date(query.from) } : {}),
      ...(query.to ? { lte: new Date(query.to) } : {}),
    };
  }

  const skip = (query.page - 1) * query.limit;
  const orderDirection =
    query.view === 'completed' || query.view === 'history' || query.view === 'missed'
      ? 'desc'
      : 'asc';

  const [total, items] = await Promise.all([
    prisma.personalTaskOccurrence.count({ where }),
    prisma.personalTaskOccurrence.findMany({
      where,
      include: occurrenceInclude,
      orderBy: { scheduledFor: orderDirection },
      skip,
      take: query.limit,
    }),
  ]);

  return {
    items: items.map(item => serializeOccurrence(item, now)),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      hasMore: skip + items.length < total,
    },
  };
}

export async function getOccurrenceById(ownerId: string, occurrenceId: string) {
  const occ = await assertOwnedOccurrenceTx(prisma, occurrenceId, ownerId);
  const now = new Date();

  const [previousOccurrences, upcomingOccurrences] = await Promise.all([
    prisma.personalTaskOccurrence.findMany({
      where: {
        personalTaskId: occ.personalTaskId,
        ownerId,
        id: { not: occ.id },
        scheduledFor: { lt: occ.scheduledFor },
      },
      include: occurrenceInclude,
      orderBy: { scheduledFor: 'desc' },
      take: 5,
    }),
    prisma.personalTaskOccurrence.findMany({
      where: {
        personalTaskId: occ.personalTaskId,
        ownerId,
        id: { not: occ.id },
        scheduledFor: { gt: occ.scheduledFor },
      },
      include: occurrenceInclude,
      orderBy: { scheduledFor: 'asc' },
      take: 5,
    }),
  ]);

  return {
    occurrence: serializeOccurrence(occ, now),
    previousOccurrences: previousOccurrences.map(o => serializeOccurrence(o, now)),
    upcomingOccurrences: upcomingOccurrences.map(o => serializeOccurrence(o, now)),
  };
}

export async function completeOccurrence(
  ownerId: string,
  occurrenceId: string,
  notes?: string | null,
) {
  const now = new Date();
  const updated = await prisma.$transaction(async tx => {
    const existing = await assertOwnedOccurrenceTx(tx, occurrenceId, ownerId);

    if (existing.status === PersonalOccurrenceStatus.COMPLETED) {
      return existing;
    }
    if (existing.status === PersonalOccurrenceStatus.CANCELLED) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Cannot complete a cancelled occurrence',
      );
    }

    const res = await tx.personalTaskOccurrence.updateMany({
      where: {
        id: existing.id,
        ownerId,
        status: {
          in: [
            PersonalOccurrenceStatus.PENDING,
            PersonalOccurrenceStatus.IN_PROGRESS,
            PersonalOccurrenceStatus.SKIPPED,
          ],
        },
      },
      data: {
        status: PersonalOccurrenceStatus.COMPLETED,
        completedAt: now,
        skippedAt: null,
        ...(notes !== undefined ? { notes: notes?.trim() || null } : {}),
      },
    });
    if (res.count !== 1) {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Occurrence changed concurrently');
    }

    await tx.personalTaskReminder.updateMany({
      where: {
        occurrenceId: existing.id,
        ownerId,
        status: {
          in: [
            PersonalReminderStatus.PENDING,
            PersonalReminderStatus.SNOOZED,
            PersonalReminderStatus.FAILED,
          ],
        },
      },
      data: { status: PersonalReminderStatus.CANCELLED },
    });

    // If this occurrence belongs to a non-recurring standalone task, keep the parent task synced cleanly
    if (!existing.recurrenceId) {
      await tx.personalTask.updateMany({
        where: {
          id: existing.personalTaskId,
          ownerId,
          status: { in: [PersonalTaskStatus.NOT_STARTED, PersonalTaskStatus.IN_PROGRESS] },
        },
        data: { status: PersonalTaskStatus.COMPLETED, completedAt: now },
      });
    }

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: existing.personalTaskId,
        userId: ownerId,
        activityType: PersonalTaskActivityType.OCCURRENCE_COMPLETED,
        previousValues: { status: existing.status, scheduledFor: existing.scheduledFor.toISOString() },
        newValues: { status: PersonalOccurrenceStatus.COMPLETED, completedAt: now.toISOString() },
      },
    });

    return tx.personalTaskOccurrence.findUniqueOrThrow({
      where: { id: existing.id },
      include: occurrenceInclude,
    });
  });

  return serializeOccurrence(updated, now);
}

export async function skipOccurrence(
  ownerId: string,
  occurrenceId: string,
  notes?: string | null,
) {
  const now = new Date();
  const updated = await prisma.$transaction(async tx => {
    const existing = await assertOwnedOccurrenceTx(tx, occurrenceId, ownerId);

    if (existing.status === PersonalOccurrenceStatus.SKIPPED) {
      return existing;
    }
    if (
      existing.status === PersonalOccurrenceStatus.COMPLETED ||
      existing.status === PersonalOccurrenceStatus.CANCELLED
    ) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot skip a ${existing.status.toLowerCase()} occurrence`,
      );
    }

    await tx.personalTaskOccurrence.update({
      where: { id: existing.id },
      data: {
        status: PersonalOccurrenceStatus.SKIPPED,
        skippedAt: now,
        ...(notes !== undefined ? { notes: notes?.trim() || null } : {}),
      },
    });

    await tx.personalTaskReminder.updateMany({
      where: {
        occurrenceId: existing.id,
        ownerId,
        status: {
          in: [
            PersonalReminderStatus.PENDING,
            PersonalReminderStatus.SNOOZED,
            PersonalReminderStatus.FAILED,
          ],
        },
      },
      data: { status: PersonalReminderStatus.CANCELLED },
    });

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: existing.personalTaskId,
        userId: ownerId,
        activityType: PersonalTaskActivityType.OCCURRENCE_SKIPPED,
        previousValues: { status: existing.status, scheduledFor: existing.scheduledFor.toISOString() },
        newValues: { status: PersonalOccurrenceStatus.SKIPPED, skippedAt: now.toISOString() },
      },
    });

    return tx.personalTaskOccurrence.findUniqueOrThrow({
      where: { id: existing.id },
      include: occurrenceInclude,
    });
  });

  return serializeOccurrence(updated, now);
}

export async function rescheduleOccurrence(
  ownerId: string,
  occurrenceId: string,
  input: RescheduleOccurrenceInput,
) {
  const now = new Date();
  const nextScheduledFor = new Date(input.scheduledFor);
  const updated = await prisma.$transaction(async tx => {
    const existing = await assertOwnedOccurrenceTx(tx, occurrenceId, ownerId);

    if (
      existing.status === PersonalOccurrenceStatus.COMPLETED ||
      existing.status === PersonalOccurrenceStatus.CANCELLED
    ) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot reschedule a ${existing.status.toLowerCase()} occurrence`,
      );
    }

    const defaultDurationMs =
      existing.dueAt && existing.scheduledFor
        ? Math.max(0, existing.dueAt.getTime() - existing.scheduledFor.getTime())
        : null;

    const nextDueAt =
      input.dueAt !== undefined
        ? input.dueAt
          ? new Date(input.dueAt)
          : null
        : defaultDurationMs !== null
          ? new Date(nextScheduledFor.getTime() + defaultDurationMs)
          : null;

    if (nextDueAt && nextDueAt.getTime() < nextScheduledFor.getTime()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'dueAt cannot be earlier than scheduledFor');
    }

    if (input.scope === 'THIS_ONLY' || !existing.recurrenceId) {
      // Check unique collision if another occurrence on same recurrence already owns nextScheduledFor
      if (existing.recurrenceId) {
        const collision = await tx.personalTaskOccurrence.findFirst({
          where: {
            recurrenceId: existing.recurrenceId,
            scheduledFor: nextScheduledFor,
            id: { not: existing.id },
          },
        });
        if (collision) {
          throw new AppError(
            409,
            'CONFLICT',
            'Another occurrence for this recurrence is already scheduled at that timestamp',
          );
        }
      }

      await tx.personalTaskOccurrence.update({
        where: { id: existing.id },
        data: {
          scheduledFor: nextScheduledFor,
          dueAt: nextDueAt,
          status:
            existing.status === PersonalOccurrenceStatus.SKIPPED
              ? PersonalOccurrenceStatus.PENDING
              : existing.status,
          skippedAt: null,
          isCustomized: true,
          ...(input.title !== undefined ? { titleOverride: input.title.trim() } : {}),
          ...(input.description !== undefined
            ? { descriptionOverride: input.description?.trim() || null }
            : {}),
          ...(input.priority !== undefined ? { priorityOverride: input.priority } : {}),
        },
      });

      // Recompute non-dismissed, non-custom relative reminders attached to this occurrence
      const activeReminders = await tx.personalTaskReminder.findMany({
        where: {
          occurrenceId: existing.id,
          status: {
            in: [
              PersonalReminderStatus.PENDING,
              PersonalReminderStatus.SNOOZED,
              PersonalReminderStatus.FAILED,
            ],
          },
        },
      });

      for (const rem of activeReminders) {
        if (rem.offsetType !== PersonalReminderOffsetType.CUSTOM) {
          const nextRemAt = computeReminderTimestamp(nextScheduledFor, rem.offsetType);
          await tx.personalTaskReminder.update({
            where: { id: rem.id },
            data: {
              reminderAt: nextRemAt,
              status: PersonalReminderStatus.PENDING,
              snoozedUntil: null,
              attempts: 0,
              nextRetryAt: null,
              lastError: null,
            },
          });
        }
      }
    } else {
      // THIS_AND_FUTURE: shift wall-clock time & regenerate future pending un-customized occurrences
      const rec = await tx.personalTaskRecurrence.findUniqueOrThrow({
        where: { id: existing.recurrenceId },
      });
      const parts = getZonedDateParts(nextScheduledFor, rec.timezone);
      const nextTimeOfDayMinutes = parts.hour * 60 + parts.minute;
      const nextDurationMinutes = nextDueAt
        ? Math.round((nextDueAt.getTime() - nextScheduledFor.getTime()) / 60_000)
        : rec.durationMinutes;

      await tx.personalTaskOccurrence.deleteMany({
        where: {
          recurrenceId: rec.id,
          id: { not: existing.id },
          status: PersonalOccurrenceStatus.PENDING,
          isCustomized: false,
          scheduledFor: { gt: existing.scheduledFor },
        },
      });

      await tx.personalTaskOccurrence.update({
        where: { id: existing.id },
        data: {
          scheduledFor: nextScheduledFor,
          dueAt: nextDueAt,
          ...(input.title !== undefined ? { titleOverride: input.title.trim() } : {}),
          ...(input.description !== undefined
            ? { descriptionOverride: input.description?.trim() || null }
            : {}),
          ...(input.priority !== undefined ? { priorityOverride: input.priority } : {}),
        },
      });

      const updatedRec = await tx.personalTaskRecurrence.update({
        where: { id: rec.id },
        data: {
          timeOfDayMinutes: nextTimeOfDayMinutes,
          durationMinutes: nextDurationMinutes,
        },
      });

      await generateOccurrencesForRecurrenceTx(tx, updatedRec, {
        now,
        minScheduledFor: new Date(nextScheduledFor.getTime() + 60_000),
      });
    }

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: existing.personalTaskId,
        userId: ownerId,
        activityType: PersonalTaskActivityType.OCCURRENCE_RESCHEDULED,
        previousValues: {
          scheduledFor: existing.scheduledFor.toISOString(),
          dueAt: existing.dueAt?.toISOString() ?? null,
        },
        newValues: {
          scope: input.scope,
          scheduledFor: nextScheduledFor.toISOString(),
          dueAt: nextDueAt?.toISOString() ?? null,
        },
      },
    });

    return tx.personalTaskOccurrence.findUniqueOrThrow({
      where: { id: existing.id },
      include: occurrenceInclude,
    });
  });

  return serializeOccurrence(updated, now);
}

export async function createReminderForOccurrence(
  ownerId: string,
  occurrenceId: string,
  input: CreateReminderInput,
) {
  const now = new Date();
  const created = await prisma.$transaction(async tx => {
    const occ = await assertOwnedOccurrenceTx(tx, occurrenceId, ownerId);

    if (
      occ.status === PersonalOccurrenceStatus.COMPLETED ||
      occ.status === PersonalOccurrenceStatus.SKIPPED ||
      occ.status === PersonalOccurrenceStatus.CANCELLED
    ) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot add reminders to a ${occ.status.toLowerCase()} occurrence`,
      );
    }

    const activeCount = await tx.personalTaskReminder.count({
      where: {
        occurrenceId: occ.id,
        status: {
          in: [
            PersonalReminderStatus.PENDING,
            PersonalReminderStatus.SNOOZED,
            PersonalReminderStatus.PROCESSING,
            PersonalReminderStatus.FAILED,
          ],
        },
      },
    });
    if (activeCount >= MAX_ACTIVE_REMINDERS_PER_OCCURRENCE) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `Maximum ${MAX_ACTIVE_REMINDERS_PER_OCCURRENCE} active reminders allowed per occurrence`,
      );
    }

    const reminderAt = computeReminderTimestamp(
      occ.scheduledFor,
      input.offsetType,
      input.customReminderAt,
    );
    validateReminderWindow(reminderAt, now);

    const duplicate = await tx.personalTaskReminder.findUnique({
      where: {
        occurrenceId_offsetType_reminderAt: {
          occurrenceId: occ.id,
          offsetType: input.offsetType,
          reminderAt,
        },
      },
    });
    if (duplicate) {
      throw new AppError(
        409,
        'CONFLICT',
        'A reminder with the same timing already exists for this occurrence',
      );
    }

    return tx.personalTaskReminder.create({
      data: {
        occurrenceId: occ.id,
        ownerId,
        offsetType: input.offsetType,
        offsetMinutes: computeOffsetMinutes(input.offsetType),
        reminderAt,
        status: PersonalReminderStatus.PENDING,
      },
    });
  });

  return serializeReminder(created);
}

export async function updateReminder(
  ownerId: string,
  reminderId: string,
  input: UpdateReminderInput,
) {
  const now = new Date();
  const updated = await prisma.$transaction(async tx => {
    const existing = await assertOwnedReminderTx(tx, reminderId, ownerId);
    const nextOffsetType = input.offsetType ?? existing.offsetType;
    const nextReminderAt = computeReminderTimestamp(
      existing.occurrence.scheduledFor,
      nextOffsetType,
      input.customReminderAt ?? existing.reminderAt,
    );
    validateReminderWindow(nextReminderAt, now);

    const collision = await tx.personalTaskReminder.findFirst({
      where: {
        occurrenceId: existing.occurrenceId,
        offsetType: nextOffsetType,
        reminderAt: nextReminderAt,
        id: { not: existing.id },
      },
    });
    if (collision) {
      throw new AppError(409, 'CONFLICT', 'Another reminder already uses this schedule');
    }

    return tx.personalTaskReminder.update({
      where: { id: existing.id },
      data: {
        offsetType: nextOffsetType,
        offsetMinutes: computeOffsetMinutes(nextOffsetType),
        reminderAt: nextReminderAt,
        status: PersonalReminderStatus.PENDING,
        snoozedUntil: null,
        dismissedAt: null,
        attempts: 0,
        nextRetryAt: null,
        lastError: null,
      },
    });
  });

  return serializeReminder(updated);
}

export async function deleteReminder(ownerId: string, reminderId: string) {
  await prisma.$transaction(async tx => {
    const existing = await assertOwnedReminderTx(tx, reminderId, ownerId);
    await tx.personalTaskReminder.delete({ where: { id: existing.id } });
  });
  return { deleted: true, reminderId };
}

export async function snoozeReminder(
  ownerId: string,
  reminderId: string,
  input: SnoozeReminderInput,
) {
  const now = new Date();
  const snoozedUntil = input.snoozeUntil
    ? new Date(input.snoozeUntil)
    : new Date(now.getTime() + (input.minutes ?? 10) * 60_000);

  if (Number.isNaN(snoozedUntil.getTime()) || snoozedUntil.getTime() <= now.getTime()) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Snooze time must be strictly in the future',
    );
  }
  validateReminderWindow(snoozedUntil, now);

  const updated = await prisma.$transaction(async tx => {
    const existing = await assertOwnedReminderTx(tx, reminderId, ownerId);

    const saved = await tx.personalTaskReminder.update({
      where: { id: existing.id },
      data: {
        status: PersonalReminderStatus.SNOOZED,
        snoozedUntil,
        reminderAt: snoozedUntil,
        attempts: 0,
        nextRetryAt: null,
        lastError: null,
        dismissedAt: null,
      },
    });

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: existing.occurrence.personalTaskId,
        userId: ownerId,
        activityType: PersonalTaskActivityType.REMINDER_SNOOZED,
        previousValues: { reminderAt: existing.reminderAt.toISOString() },
        newValues: { snoozedUntil: snoozedUntil.toISOString() },
      },
    });

    return saved;
  });

  return serializeReminder(updated);
}

export async function dismissReminder(ownerId: string, reminderId: string) {
  const now = new Date();
  const updated = await prisma.$transaction(async tx => {
    const existing = await assertOwnedReminderTx(tx, reminderId, ownerId);
    const saved = await tx.personalTaskReminder.update({
      where: { id: existing.id },
      data: {
        status: PersonalReminderStatus.DISMISSED,
        dismissedAt: now,
      },
    });

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: existing.occurrence.personalTaskId,
        userId: ownerId,
        activityType: PersonalTaskActivityType.REMINDER_DISMISSED,
        newValues: { dismissedAt: now.toISOString() },
      },
    });
    return saved;
  });

  return serializeReminder(updated);
}

export async function ackReminderDelivery(ownerId: string, reminderId: string) {
  const now = new Date();
  const updated = await prisma.$transaction(async tx => {
    const existing = await assertOwnedReminderTx(tx, reminderId, ownerId);
    if (
      existing.status === PersonalReminderStatus.DISMISSED ||
      existing.status === PersonalReminderStatus.CANCELLED
    ) {
      return existing;
    }
    return tx.personalTaskReminder.update({
      where: { id: existing.id },
      data: {
        status: PersonalReminderStatus.SENT,
        deliveredAt: existing.deliveredAt ?? now,
      },
    });
  });

  return serializeReminder(updated);
}

export async function listUpcomingRemindersForSync(ownerId: string, limit: number = 48) {
  const now = new Date();
  const reminders = await prisma.personalTaskReminder.findMany({
    where: {
      ownerId,
      status: {
        in: [PersonalReminderStatus.PENDING, PersonalReminderStatus.SNOOZED],
      },
      reminderAt: { gt: now },
      occurrence: {
        status: {
          in: [PersonalOccurrenceStatus.PENDING, PersonalOccurrenceStatus.IN_PROGRESS],
        },
        OR: [{ recurrenceId: null }, { recurrence: { isActive: true } }],
      },
    },
    include: {
      occurrence: {
        select: {
          id: true,
          personalTaskId: true,
          scheduledFor: true,
          dueAt: true,
          titleOverride: true,
          personalTask: { select: { title: true } },
        },
      },
    },
    orderBy: { reminderAt: 'asc' },
    take: limit,
  });

  return reminders.map(r => ({
    ...serializeReminder(r),
    taskId: r.occurrence.personalTaskId,
    taskTitle: r.occurrence.titleOverride ?? r.occurrence.personalTask.title,
    scheduledFor: r.occurrence.scheduledFor.toISOString(),
    dueAt: r.occurrence.dueAt ? r.occurrence.dueAt.toISOString() : null,
  }));
}

export async function syncStandaloneTaskRemindersTx(
  tx: Prisma.TransactionClient,
  params: {
    taskId: string;
    ownerId: string;
    scheduledFor: Date | null;
    dueAt: Date | null;
    reminders: ReminderConfigInput[];
  },
): Promise<void> {
  // Locate existing standalone occurrence (recurrenceId: null) if one exists
  const existingOcc = await tx.personalTaskOccurrence.findFirst({
    where: {
      personalTaskId: params.taskId,
      ownerId: params.ownerId,
      recurrenceId: null,
    },
    orderBy: { createdAt: 'asc' },
  });

  if (params.reminders.length === 0) {
    if (existingOcc) {
      await tx.personalTaskReminder.deleteMany({
        where: {
          occurrenceId: existingOcc.id,
          status: { in: [PersonalReminderStatus.PENDING, PersonalReminderStatus.SNOOZED] },
        },
      });
    }
    return;
  }

  const now = new Date();
  const effectiveSchedule = params.scheduledFor ?? params.dueAt ?? now;
  const effectiveDueAt =
    params.dueAt && params.dueAt.getTime() >= effectiveSchedule.getTime()
      ? params.dueAt
      : params.dueAt ?? null;

  const occ = existingOcc
    ? await tx.personalTaskOccurrence.update({
        where: { id: existingOcc.id },
        data: { scheduledFor: effectiveSchedule, dueAt: effectiveDueAt },
      })
    : await tx.personalTaskOccurrence.create({
        data: {
          personalTaskId: params.taskId,
          ownerId: params.ownerId,
          recurrenceId: null,
          scheduledFor: effectiveSchedule,
          dueAt: effectiveDueAt,
          status: PersonalOccurrenceStatus.PENDING,
        },
      });

  // Replace unsent standalone reminders with requested configuration
  await tx.personalTaskReminder.deleteMany({
    where: {
      occurrenceId: occ.id,
      status: {
        in: [
          PersonalReminderStatus.PENDING,
          PersonalReminderStatus.SNOOZED,
          PersonalReminderStatus.FAILED,
        ],
      },
    },
  });

  const rows: Prisma.PersonalTaskReminderCreateManyInput[] = [];
  for (const cfg of params.reminders.slice(0, MAX_ACTIVE_REMINDERS_PER_OCCURRENCE)) {
    const reminderAt = computeReminderTimestamp(
      effectiveSchedule,
      cfg.offsetType,
      cfg.customReminderAt,
    );
    validateReminderWindow(reminderAt, now);
    rows.push({
      occurrenceId: occ.id,
      ownerId: params.ownerId,
      offsetType: cfg.offsetType,
      offsetMinutes: computeOffsetMinutes(cfg.offsetType),
      reminderAt,
      status: PersonalReminderStatus.PENDING,
    });
  }

  if (rows.length > 0) {
    await tx.personalTaskReminder.createMany({
      data: rows,
      skipDuplicates: true,
    });
  }
}
