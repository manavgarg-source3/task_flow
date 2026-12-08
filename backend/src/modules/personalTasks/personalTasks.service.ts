import {
  PersonalOccurrenceStatus,
  PersonalReminderStatus,
  PersonalTaskActivityType,
  PersonalTaskPriority,
  PersonalTaskStatus,
  Prisma,
} from '@prisma/client';
import { prisma } from '../../database/prisma';
import { AppError } from '../../utils/errors';
import {
  CreatePersonalCategoryInput,
  CreatePersonalTaskInput,
  ListPersonalTasksQuery,
  UpdatePersonalCategoryInput,
  UpdatePersonalTaskInput,
} from './personalTasks.schema';
import {
  occurrenceInclude,
  parseDefaultReminderOffsets,
  serializeOccurrence,
  syncStandaloneTaskRemindersTx,
} from './recurrence.service';

const DEFAULT_CATEGORIES: Array<{ name: string; color: string; icon: string }> = [
  { name: 'Routine', color: '#75816B', icon: 'repeat' },
  { name: 'Learning', color: '#A66B52', icon: 'book-open' },
  { name: 'Innovation', color: '#B68A49', icon: 'lightbulb' },
  { name: 'Health', color: '#64816A', icon: 'heart' },
  { name: 'Personal', color: '#77766E', icon: 'user' },
  { name: 'Planning', color: '#55614C', icon: 'calendar' },
  { name: 'Administrative', color: '#8E543B', icon: 'briefcase' },
  { name: 'Other', color: '#89877F', icon: 'folder' },
];

const PRIORITY_WEIGHT: Record<PersonalTaskPriority, number> = {
  URGENT: 4,
  HIGH: 3,
  NORMAL: 2,
  LOW: 1,
};

function normalizeCategoryName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function computePersonalDayBounds(
  now: Date = new Date(),
  timezoneOffsetMinutes?: number,
): { startOfDay: Date; endOfDay: Date } {
  // Default to UTC day bounds if client timezone offset is not passed
  const offsetMs = (timezoneOffsetMinutes ?? 0) * 60 * 1000;
  const shifted = new Date(now.getTime() - offsetMs);
  const startShifted = new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
      0,
      0,
      0,
      0,
    ),
  );
  const endShifted = new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
      23,
      59,
      59,
      999,
    ),
  );
  return {
    startOfDay: new Date(startShifted.getTime() + offsetMs),
    endOfDay: new Date(endShifted.getTime() + offsetMs),
  };
}

export function computeDateFilterBounds(
  dateStr: string,
  timezoneOffsetMinutes?: number,
): { start: Date; end: Date } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const offsetMs = (timezoneOffsetMinutes ?? 0) * 60 * 1000;
  const start = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0) + offsetMs);
  const end = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999) + offsetMs);
  return { start, end };
}

export function computeIsPersonalTaskOverdue(
  status: PersonalTaskStatus,
  dueAt: Date | null,
  now: Date = new Date(),
): boolean {
  if (!dueAt) return false;
  if (status !== 'NOT_STARTED' && status !== 'IN_PROGRESS') return false;
  return dueAt.getTime() < now.getTime();
}

const taskInclude = {
  category: {
    select: {
      id: true,
      name: true,
      color: true,
      icon: true,
      isDefault: true,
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
      durationMinutes: true,
      startDate: true,
      endDate: true,
      timezone: true,
      horizonDays: true,
      isActive: true,
      pausedAt: true,
      nextOccurrenceAt: true,
      defaultReminderOffsets: true,
    },
  },
} satisfies Prisma.PersonalTaskInclude;

type PersonalTaskWithCategory = Prisma.PersonalTaskGetPayload<{
  include: typeof taskInclude;
}>;

function serializeCategory(cat: {
  id: string;
  name: string;
  color: string;
  icon: string;
  isDefault: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}) {
  return {
    id: cat.id,
    name: cat.name,
    color: cat.color,
    icon: cat.icon,
    isDefault: cat.isDefault,
    ...(cat.createdAt ? { createdAt: cat.createdAt.toISOString() } : {}),
    ...(cat.updatedAt ? { updatedAt: cat.updatedAt.toISOString() } : {}),
  };
}

function serializePersonalTask(
  task: PersonalTaskWithCategory,
  now: Date = new Date(),
) {
  return {
    id: task.id,
    title: task.title,
    description: task.description ?? null,
    categoryId: task.categoryId ?? null,
    category: task.category ? serializeCategory(task.category) : null,
    priority: task.priority,
    status: task.status,
    isOverdue: computeIsPersonalTaskOverdue(task.status, task.dueAt, now),
    startAt: task.startAt ? task.startAt.toISOString() : null,
    dueAt: task.dueAt ? task.dueAt.toISOString() : null,
    estimatedDurationMinutes: task.estimatedDurationMinutes ?? null,
    completedAt: task.completedAt ? task.completedAt.toISOString() : null,
    cancelledAt: task.cancelledAt ? task.cancelledAt.toISOString() : null,
    recurrence: task.recurrence
      ? {
          id: task.recurrence.id,
          frequency: task.recurrence.frequency,
          interval: task.recurrence.interval,
          weekdays: task.recurrence.weekdays,
          dayOfMonth: task.recurrence.dayOfMonth ?? null,
          monthlyRule: task.recurrence.monthlyRule,
          customUnit: task.recurrence.customUnit ?? null,
          timeOfDayMinutes: task.recurrence.timeOfDayMinutes,
          durationMinutes: task.recurrence.durationMinutes ?? null,
          startDate: task.recurrence.startDate.toISOString(),
          endDate: task.recurrence.endDate ? task.recurrence.endDate.toISOString() : null,
          timezone: task.recurrence.timezone,
          horizonDays: task.recurrence.horizonDays,
          isActive: task.recurrence.isActive,
          pausedAt: task.recurrence.pausedAt ? task.recurrence.pausedAt.toISOString() : null,
          nextOccurrenceAt: task.recurrence.nextOccurrenceAt
            ? task.recurrence.nextOccurrenceAt.toISOString()
            : null,
          defaultReminders: parseDefaultReminderOffsets(
            task.recurrence.defaultReminderOffsets,
          ),
        }
      : null,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  };
}

function serializeActivity(act: {
  id: string;
  personalTaskId: string;
  activityType: PersonalTaskActivityType;
  previousValues: Prisma.JsonValue | null;
  newValues: Prisma.JsonValue | null;
  createdAt: Date;
}) {
  return {
    id: act.id,
    personalTaskId: act.personalTaskId,
    activityType: act.activityType,
    previousValues: act.previousValues,
    newValues: act.newValues,
    createdAt: act.createdAt.toISOString(),
  };
}

export async function ensureDefaultCategoriesForUser(ownerId: string) {
  await prisma.personalTaskCategory.createMany({
    data: DEFAULT_CATEGORIES.map(c => ({
      ownerId,
      name: c.name,
      nameNormalized: normalizeCategoryName(c.name),
      color: c.color,
      icon: c.icon,
      isDefault: true,
    })),
    skipDuplicates: true,
  });
}

async function assertOwnedTask(
  tx: Prisma.TransactionClient | typeof prisma,
  taskId: string,
  ownerId: string,
) {
  const existing = await tx.personalTask.findUnique({
    where: { id: taskId },
    include: taskInclude,
  });
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Personal task not found');
  }
  if (existing.ownerId !== ownerId) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You do not have permission to access this personal task',
    );
  }
  return existing;
}

async function assertOwnedCategory(
  tx: Prisma.TransactionClient | typeof prisma,
  categoryId: string,
  ownerId: string,
) {
  const category = await tx.personalTaskCategory.findUnique({
    where: { id: categoryId },
  });
  if (!category) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Personal task category not found', [
      { field: 'categoryId', issue: 'Invalid or unknown categoryId' },
    ]);
  }
  if (category.ownerId !== ownerId) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You cannot use or modify another user\'s category',
    );
  }
  return category;
}

export async function listPersonalCategories(ownerId: string) {
  await ensureDefaultCategoriesForUser(ownerId);
  const categories = await prisma.personalTaskCategory.findMany({
    where: { ownerId },
    orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
  });
  return categories.map(serializeCategory);
}

export async function createPersonalCategory(
  ownerId: string,
  input: CreatePersonalCategoryInput,
) {
  await ensureDefaultCategoriesForUser(ownerId);
  const nameNormalized = normalizeCategoryName(input.name);
  const duplicate = await prisma.personalTaskCategory.findUnique({
    where: { ownerId_nameNormalized: { ownerId, nameNormalized } },
  });
  if (duplicate) {
    throw new AppError(
      409,
      'CONFLICT',
      `Category "${input.name.trim()}" already exists`,
    );
  }

  const created = await prisma.personalTaskCategory.create({
    data: {
      ownerId,
      name: input.name.trim(),
      nameNormalized,
      color: input.color,
      icon: input.icon,
      isDefault: false,
    },
  });
  return serializeCategory(created);
}

export async function updatePersonalCategory(
  ownerId: string,
  categoryId: string,
  input: UpdatePersonalCategoryInput,
) {
  const existing = await assertOwnedCategory(prisma, categoryId, ownerId);

  let nextName = existing.name;
  let nextNormalized = existing.nameNormalized;
  if (input.name !== undefined) {
    nextName = input.name.trim();
    nextNormalized = normalizeCategoryName(nextName);
    if (nextNormalized !== existing.nameNormalized) {
      const collision = await prisma.personalTaskCategory.findUnique({
        where: {
          ownerId_nameNormalized: { ownerId, nameNormalized: nextNormalized },
        },
      });
      if (collision) {
        throw new AppError(
          409,
          'CONFLICT',
          `Category "${nextName}" already exists`,
        );
      }
    }
  }

  const updated = await prisma.personalTaskCategory.update({
    where: { id: existing.id },
    data: {
      name: nextName,
      nameNormalized: nextNormalized,
      ...(input.color !== undefined ? { color: input.color } : {}),
      ...(input.icon !== undefined ? { icon: input.icon } : {}),
    },
  });
  return serializeCategory(updated);
}

export async function deletePersonalCategory(
  ownerId: string,
  categoryId: string,
) {
  const existing = await assertOwnedCategory(prisma, categoryId, ownerId);
  if (existing.isDefault) {
    throw new AppError(
      409,
      'INVALID_STATE_TRANSITION',
      'Default system categories cannot be deleted, but they can be renamed or customized',
    );
  }

  await prisma.$transaction(async tx => {
    // Reassign tasks safely to uncategorized (null) before deleting custom category
    await tx.personalTask.updateMany({
      where: { ownerId, categoryId: existing.id },
      data: { categoryId: null },
    });
    await tx.personalTaskCategory.delete({
      where: { id: existing.id },
    });
  });

  return { deleted: true, reassignedToUncategorized: true };
}

export async function createPersonalTask(
  ownerId: string,
  input: CreatePersonalTaskInput,
) {
  if (input.clientRequestId) {
    const existing = await prisma.personalTask.findUnique({
      where: { clientRequestId: input.clientRequestId },
      include: taskInclude,
    });
    if (existing) {
      if (existing.ownerId !== ownerId) {
        throw new AppError(409, 'CONFLICT', 'Duplicate clientRequestId');
      }
      return serializePersonalTask(existing);
    }
  }

  if (input.categoryId) {
    await assertOwnedCategory(prisma, input.categoryId, ownerId);
  }

  const startAt = input.startAt ? new Date(input.startAt) : null;
  const dueAt = input.dueAt ? new Date(input.dueAt) : null;
  if (startAt && dueAt && dueAt.getTime() < startAt.getTime()) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Due date & time cannot be earlier than start date & time',
      [{ field: 'dueAt', issue: 'dueAt must be >= startAt' }],
    );
  }

  const created = await prisma.$transaction(async tx => {
    const task = await tx.personalTask.create({
      data: {
        ownerId,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        categoryId: input.categoryId ?? null,
        priority: input.priority,
        status: PersonalTaskStatus.NOT_STARTED,
        startAt,
        dueAt,
        estimatedDurationMinutes: input.estimatedDurationMinutes ?? null,
        clientRequestId: input.clientRequestId ?? null,
      },
      include: taskInclude,
    });

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: task.id,
        userId: ownerId,
        activityType: PersonalTaskActivityType.TASK_CREATED,
        newValues: {
          title: task.title,
          priority: task.priority,
          status: task.status,
          categoryId: task.categoryId,
          startAt: task.startAt?.toISOString() ?? null,
          dueAt: task.dueAt?.toISOString() ?? null,
        },
      },
    });

    if (input.reminders && input.reminders.length > 0) {
      await syncStandaloneTaskRemindersTx(tx, {
        taskId: task.id,
        ownerId,
        scheduledFor: task.startAt,
        dueAt: task.dueAt,
        reminders: input.reminders,
      });
    }

    return task;
  });

  return serializePersonalTask(created);
}

export async function getPersonalTasksSummary(
  ownerId: string,
  timezoneOffsetMinutes?: number,
) {
  const now = new Date();
  const { startOfDay, endOfDay } = computePersonalDayBounds(
    now,
    timezoneOffsetMinutes,
  );

  const [
    total,
    today,
    notStarted,
    inProgress,
    completed,
    overdue,
    cancelled,
    upcoming,
    recurringActive,
    missedOccurrences,
    upcomingOccurrences,
  ] = await Promise.all([
    prisma.personalTask.count({
      where: { ownerId, status: { not: PersonalTaskStatus.CANCELLED } },
    }),
    prisma.personalTask.count({
      where: {
        ownerId,
        status: { in: ['NOT_STARTED', 'IN_PROGRESS'] },
        dueAt: { gte: startOfDay, lte: endOfDay },
      },
    }),
    prisma.personalTask.count({
      where: { ownerId, status: PersonalTaskStatus.NOT_STARTED },
    }),
    prisma.personalTask.count({
      where: { ownerId, status: PersonalTaskStatus.IN_PROGRESS },
    }),
    prisma.personalTask.count({
      where: { ownerId, status: PersonalTaskStatus.COMPLETED },
    }),
    prisma.personalTask.count({
      where: {
        ownerId,
        status: { in: ['NOT_STARTED', 'IN_PROGRESS'] },
        dueAt: { lt: now },
      },
    }),
    prisma.personalTask.count({
      where: { ownerId, status: PersonalTaskStatus.CANCELLED },
    }),
    prisma.personalTask.count({
      where: {
        ownerId,
        status: { in: ['NOT_STARTED', 'IN_PROGRESS'] },
        dueAt: { gt: endOfDay },
      },
    }),
    prisma.personalTaskRecurrence.count({
      where: { ownerId, isActive: true },
    }),
    prisma.personalTaskOccurrence.count({
      where: {
        ownerId,
        status: { in: ['PENDING', 'IN_PROGRESS'] },
        OR: [{ dueAt: { lt: now } }, { dueAt: null, scheduledFor: { lt: now } }],
      },
    }),
    prisma.personalTaskOccurrence.count({
      where: {
        ownerId,
        status: { in: ['PENDING', 'IN_PROGRESS'] },
        scheduledFor: { gt: now },
      },
    }),
  ]);

  return {
    total,
    today,
    notStarted,
    inProgress,
    completed,
    overdue,
    cancelled,
    upcoming,
    recurringActive,
    missedOccurrences,
    upcomingOccurrences,
  };
}

export async function listPersonalTasks(
  ownerId: string,
  query: ListPersonalTasksQuery,
) {
  const now = new Date();
  const { startOfDay, endOfDay } = computePersonalDayBounds(
    now,
    query.timezoneOffsetMinutes,
  );

  const where: Prisma.PersonalTaskWhereInput = { ownerId };

  if (query.status) {
    where.status = query.status;
  } else {
    switch (query.view) {
      case 'today':
        where.status = { in: ['NOT_STARTED', 'IN_PROGRESS'] };
        where.dueAt = { gte: startOfDay, lte: endOfDay };
        break;
      case 'upcoming':
        where.status = { in: ['NOT_STARTED', 'IN_PROGRESS'] };
        where.dueAt = { gt: endOfDay };
        break;
      case 'in_progress':
        where.status = PersonalTaskStatus.IN_PROGRESS;
        break;
      case 'completed':
        where.status = PersonalTaskStatus.COMPLETED;
        break;
      case 'overdue':
        where.status = { in: ['NOT_STARTED', 'IN_PROGRESS'] };
        where.dueAt = { lt: now };
        break;
      case 'cancelled':
        where.status = PersonalTaskStatus.CANCELLED;
        break;
      case 'all':
      default:
        break;
    }
  }

  if (query.categoryId) {
    if (query.categoryId === 'uncategorized') {
      where.categoryId = null;
    } else {
      where.categoryId = query.categoryId;
    }
  }

  if (query.priority) {
    where.priority = query.priority;
  }

  if (query.dueDate) {
    const { start, end } = computeDateFilterBounds(
      query.dueDate,
      query.timezoneOffsetMinutes,
    );
    where.dueAt = { gte: start, lte: end };
  }

  if (query.search) {
    where.OR = [
      { title: { contains: query.search, mode: 'insensitive' } },
      { description: { contains: query.search, mode: 'insensitive' } },
    ];
  }

  const skip = (query.page - 1) * query.limit;

  // Priority weight sorting uses in-memory stable sort on user-scoped tasks when requested
  if (query.sortBy === 'priority') {
    const [total, allMatched] = await Promise.all([
      prisma.personalTask.count({ where }),
      prisma.personalTask.findMany({
        where,
        include: taskInclude,
        orderBy: [{ createdAt: 'desc' }],
      }),
    ]);

    const sorted = [...allMatched].sort((a, b) => {
      const diff = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
      if (diff !== 0) {
        return query.sortOrder === 'asc' ? diff : -diff;
      }
      return b.createdAt.getTime() - a.createdAt.getTime();
    });

    const sliced = sorted.slice(skip, skip + query.limit);
    return {
      items: sliced.map(item => serializePersonalTask(item, now)),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        hasMore: skip + sliced.length < total,
      },
    };
  }

  const orderBy: Prisma.PersonalTaskOrderByWithRelationInput[] =
    query.sortBy === 'dueAt'
      ? [
          { dueAt: { sort: query.sortOrder, nulls: 'last' } },
          { createdAt: 'desc' },
        ]
      : [{ createdAt: query.sortOrder }];

  const [total, items] = await Promise.all([
    prisma.personalTask.count({ where }),
    prisma.personalTask.findMany({
      where,
      include: taskInclude,
      orderBy,
      skip,
      take: query.limit,
    }),
  ]);

  return {
    items: items.map(item => serializePersonalTask(item, now)),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      hasMore: skip + items.length < total,
    },
  };
}

export async function getPersonalTaskById(ownerId: string, taskId: string) {
  const existing = await assertOwnedTask(prisma, taskId, ownerId);
  const now = new Date();
  const [activities, occurrences] = await Promise.all([
    prisma.personalTaskActivity.findMany({
      where: { personalTaskId: existing.id, userId: ownerId },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.personalTaskOccurrence.findMany({
      where: { personalTaskId: existing.id, ownerId },
      include: occurrenceInclude,
      orderBy: { scheduledFor: 'asc' },
      take: 30,
    }),
  ]);

  return {
    task: serializePersonalTask(existing, now),
    activities: activities.map(serializeActivity),
    occurrences: occurrences.map(o => serializeOccurrence(o, now)),
  };
}

export async function updatePersonalTask(
  ownerId: string,
  taskId: string,
  input: UpdatePersonalTaskInput,
) {
  if (input.categoryId) {
    await assertOwnedCategory(prisma, input.categoryId, ownerId);
  }

  const updated = await prisma.$transaction(async tx => {
    const existing = await assertOwnedTask(tx, taskId, ownerId);

    if (
      existing.status === PersonalTaskStatus.COMPLETED ||
      existing.status === PersonalTaskStatus.CANCELLED
    ) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot edit a ${existing.status.toLowerCase()} personal task. Reopen it first.`,
      );
    }

    const nextStartAt =
      input.startAt === undefined
        ? existing.startAt
        : input.startAt === null
          ? null
          : new Date(input.startAt);
    const nextDueAt =
      input.dueAt === undefined
        ? existing.dueAt
        : input.dueAt === null
          ? null
          : new Date(input.dueAt);

    if (
      nextStartAt &&
      nextDueAt &&
      nextDueAt.getTime() < nextStartAt.getTime()
    ) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Due date & time cannot be earlier than start date & time',
        [{ field: 'dueAt', issue: 'dueAt must be >= startAt' }],
      );
    }

    const datesChanged =
      (input.startAt !== undefined &&
        (existing.startAt?.toISOString() ?? null) !==
          (nextStartAt?.toISOString() ?? null)) ||
      (input.dueAt !== undefined &&
        (existing.dueAt?.toISOString() ?? null) !==
          (nextDueAt?.toISOString() ?? null));

    const otherChanged =
      (input.title !== undefined && input.title.trim() !== existing.title) ||
      (input.description !== undefined &&
        (input.description?.trim() || null) !== existing.description) ||
      (input.categoryId !== undefined && input.categoryId !== existing.categoryId) ||
      (input.priority !== undefined && input.priority !== existing.priority) ||
      (input.estimatedDurationMinutes !== undefined &&
        input.estimatedDurationMinutes !== existing.estimatedDurationMinutes);

    const saved = await tx.personalTask.update({
      where: { id: existing.id },
      data: {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.description !== undefined
          ? { description: input.description?.trim() || null }
          : {}),
        ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.startAt !== undefined ? { startAt: nextStartAt } : {}),
        ...(input.dueAt !== undefined ? { dueAt: nextDueAt } : {}),
        ...(input.estimatedDurationMinutes !== undefined
          ? { estimatedDurationMinutes: input.estimatedDurationMinutes }
          : {}),
      },
      include: taskInclude,
    });

    if (datesChanged) {
      await tx.personalTaskActivity.create({
        data: {
          personalTaskId: saved.id,
          userId: ownerId,
          activityType: PersonalTaskActivityType.TASK_RESCHEDULED,
          previousValues: {
            startAt: existing.startAt?.toISOString() ?? null,
            dueAt: existing.dueAt?.toISOString() ?? null,
          },
          newValues: {
            startAt: saved.startAt?.toISOString() ?? null,
            dueAt: saved.dueAt?.toISOString() ?? null,
          },
        },
      });
    }

    if (otherChanged || !datesChanged) {
      await tx.personalTaskActivity.create({
        data: {
          personalTaskId: saved.id,
          userId: ownerId,
          activityType: PersonalTaskActivityType.TASK_UPDATED,
          previousValues: {
            title: existing.title,
            description: existing.description,
            categoryId: existing.categoryId,
            priority: existing.priority,
            estimatedDurationMinutes: existing.estimatedDurationMinutes,
          },
          newValues: {
            title: saved.title,
            description: saved.description,
            categoryId: saved.categoryId,
            priority: saved.priority,
            estimatedDurationMinutes: saved.estimatedDurationMinutes,
          },
        },
      });
    }

    if (input.reminders !== undefined && !existing.recurrence) {
      await syncStandaloneTaskRemindersTx(tx, {
        taskId: saved.id,
        ownerId,
        scheduledFor: saved.startAt,
        dueAt: saved.dueAt,
        reminders: input.reminders,
      });
    }

    return saved;
  });

  return serializePersonalTask(updated);
}

export async function startPersonalTask(ownerId: string, taskId: string) {
  const result = await prisma.$transaction(async tx => {
    const existing = await assertOwnedTask(tx, taskId, ownerId);

    if (existing.status === PersonalTaskStatus.IN_PROGRESS) {
      return existing;
    }
    if (existing.status !== PersonalTaskStatus.NOT_STARTED) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot start a personal task in ${existing.status} state`,
      );
    }

    const updated = await tx.personalTask.updateMany({
      where: {
        id: existing.id,
        ownerId,
        status: PersonalTaskStatus.NOT_STARTED,
      },
      data: {
        status: PersonalTaskStatus.IN_PROGRESS,
      },
    });
    if (updated.count !== 1) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Task status changed concurrently; please refresh',
      );
    }

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: existing.id,
        userId: ownerId,
        activityType: PersonalTaskActivityType.TASK_STARTED,
        previousValues: { status: existing.status },
        newValues: { status: PersonalTaskStatus.IN_PROGRESS },
      },
    });

    return tx.personalTask.findUniqueOrThrow({
      where: { id: existing.id },
      include: taskInclude,
    });
  });

  return serializePersonalTask(result);
}

export async function completePersonalTask(ownerId: string, taskId: string) {
  const now = new Date();
  const result = await prisma.$transaction(async tx => {
    const existing = await assertOwnedTask(tx, taskId, ownerId);

    if (existing.status === PersonalTaskStatus.COMPLETED) {
      return existing;
    }
    if (existing.status === PersonalTaskStatus.CANCELLED) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Cannot complete a cancelled personal task. Reopen it first.',
      );
    }

    const updated = await tx.personalTask.updateMany({
      where: {
        id: existing.id,
        ownerId,
        status: { in: [PersonalTaskStatus.NOT_STARTED, PersonalTaskStatus.IN_PROGRESS] },
      },
      data: {
        status: PersonalTaskStatus.COMPLETED,
        completedAt: now,
      },
    });
    if (updated.count !== 1) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Task status changed concurrently; please refresh',
      );
    }

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: existing.id,
        userId: ownerId,
        activityType: PersonalTaskActivityType.TASK_COMPLETED,
        previousValues: { status: existing.status },
        newValues: {
          status: PersonalTaskStatus.COMPLETED,
          completedAt: now.toISOString(),
        },
      },
    });

    if (!existing.recurrence) {
      await tx.personalTaskOccurrence.updateMany({
        where: {
          personalTaskId: existing.id,
          ownerId,
          recurrenceId: null,
          status: { in: [PersonalOccurrenceStatus.PENDING, PersonalOccurrenceStatus.IN_PROGRESS] },
        },
        data: { status: PersonalOccurrenceStatus.COMPLETED, completedAt: now },
      });
      await tx.personalTaskReminder.updateMany({
        where: {
          ownerId,
          occurrence: { personalTaskId: existing.id, recurrenceId: null },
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
    }

    return tx.personalTask.findUniqueOrThrow({
      where: { id: existing.id },
      include: taskInclude,
    });
  });

  return serializePersonalTask(result);
}

export async function reopenPersonalTask(ownerId: string, taskId: string) {
  const result = await prisma.$transaction(async tx => {
    const existing = await assertOwnedTask(tx, taskId, ownerId);

    if (
      existing.status !== PersonalTaskStatus.COMPLETED &&
      existing.status !== PersonalTaskStatus.CANCELLED
    ) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Only completed or cancelled personal tasks can be reopened',
      );
    }

    const updated = await tx.personalTask.updateMany({
      where: {
        id: existing.id,
        ownerId,
        status: { in: [PersonalTaskStatus.COMPLETED, PersonalTaskStatus.CANCELLED] },
      },
      data: {
        status: PersonalTaskStatus.NOT_STARTED,
        completedAt: null,
        cancelledAt: null,
      },
    });
    if (updated.count !== 1) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Task status changed concurrently; please refresh',
      );
    }

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: existing.id,
        userId: ownerId,
        activityType: PersonalTaskActivityType.TASK_REOPENED,
        previousValues: {
          status: existing.status,
          completedAt: existing.completedAt?.toISOString() ?? null,
          cancelledAt: existing.cancelledAt?.toISOString() ?? null,
        },
        newValues: { status: PersonalTaskStatus.NOT_STARTED },
      },
    });

    return tx.personalTask.findUniqueOrThrow({
      where: { id: existing.id },
      include: taskInclude,
    });
  });

  return serializePersonalTask(result);
}

export async function cancelPersonalTask(ownerId: string, taskId: string) {
  const now = new Date();
  const result = await prisma.$transaction(async tx => {
    const existing = await assertOwnedTask(tx, taskId, ownerId);

    if (existing.status === PersonalTaskStatus.CANCELLED) {
      return existing;
    }
    if (existing.status === PersonalTaskStatus.COMPLETED) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Cannot cancel an already completed personal task',
      );
    }

    const updated = await tx.personalTask.updateMany({
      where: {
        id: existing.id,
        ownerId,
        status: { in: [PersonalTaskStatus.NOT_STARTED, PersonalTaskStatus.IN_PROGRESS] },
      },
      data: {
        status: PersonalTaskStatus.CANCELLED,
        cancelledAt: now,
      },
    });
    if (updated.count !== 1) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Task status changed concurrently; please refresh',
      );
    }

    await tx.personalTaskActivity.create({
      data: {
        personalTaskId: existing.id,
        userId: ownerId,
        activityType: PersonalTaskActivityType.TASK_CANCELLED,
        previousValues: { status: existing.status },
        newValues: {
          status: PersonalTaskStatus.CANCELLED,
          cancelledAt: now.toISOString(),
        },
      },
    });

    await tx.personalTaskOccurrence.updateMany({
      where: {
        personalTaskId: existing.id,
        ownerId,
        status: { in: [PersonalOccurrenceStatus.PENDING, PersonalOccurrenceStatus.IN_PROGRESS] },
      },
      data: { status: PersonalOccurrenceStatus.CANCELLED, cancelledAt: now },
    });
    await tx.personalTaskReminder.updateMany({
      where: {
        ownerId,
        occurrence: { personalTaskId: existing.id },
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

    return tx.personalTask.findUniqueOrThrow({
      where: { id: existing.id },
      include: taskInclude,
    });
  });

  return serializePersonalTask(result);
}

export async function deletePersonalTask(ownerId: string, taskId: string) {
  await prisma.$transaction(async tx => {
    const existing = await assertOwnedTask(tx, taskId, ownerId);
    await tx.personalTask.delete({
      where: { id: existing.id },
    });
  });
  return { deleted: true };
}
