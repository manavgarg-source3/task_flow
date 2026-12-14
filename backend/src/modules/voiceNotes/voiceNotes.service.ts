import crypto from 'crypto';
import {
  NotificationType,
  Prisma,
  UserRole,
  VoiceNoteAuditAction,
  VoiceNoteSharingStatus,
  VoiceNoteUploadStatus,
} from '@prisma/client';
import { AppEnv } from '../../config/env';
import { prisma } from '../../database/prisma';
import { AppError } from '../../utils/errors';
import { enqueueNotification } from '../notifications/outbox.service';
import {
  CompleteVoiceUploadInput,
  CreateVoiceMarkerInput,
  CreateVoiceNoteInput,
  LinkVoiceNoteTaskInput,
  ListVoiceNotesQuery,
  UpdateVoiceMarkerInput,
  UpdateVoiceNoteInput,
  UpdateVoiceNoteTaskContextInput,
  UpdateVoiceNoteTaskSharingInput,
} from './voiceNotes.schema';
import {
  createVoiceAudioStorage,
  getExtensionForAudioMime,
  normalizeAudioMimeType,
  signVoiceToken,
  validateAudioBufferSignature,
  verifyVoiceToken,
  VoiceAudioStorageAdapter,
} from './voiceStorage';

const VOICE_NOTE_WITH_MARKERS = {
  owner: {
    select: {
      id: true,
      fullName: true,
      jobTitle: true,
      role: true,
    },
  },
  markers: {
    orderBy: [{ positionMs: 'asc' }, { createdAt: 'asc' }],
  },
  taskLinks: {
    where: { unlinkedAt: null },
    orderBy: { linkedAt: 'desc' },
    include: {
      task: {
        select: {
          id: true,
          title: true,
          status: true,
          priority: true,
          executionMode: true,
          sourceTeamName: true,
          assigneeId: true,
          createdById: true,
          createdBy: { select: { organizationId: true } },
          assignments: {
            where: { isActive: true },
            select: { employeeId: true },
          },
        },
      },
    },
  },
} satisfies Prisma.VoiceNoteInclude;

type VoiceNoteWithMarkers = Prisma.VoiceNoteGetPayload<{
  include: typeof VOICE_NOTE_WITH_MARKERS;
}>;

interface ActiveActor {
  id: string;
  organizationId: string;
  role: UserRole;
  isActive: boolean;
}

function isActorAuthorizedOnTaskShape(
  task: {
    assigneeId: string;
    createdBy: { organizationId: string };
    assignments: Array<{ employeeId: string }>;
  },
  actor: Pick<ActiveActor, 'id' | 'organizationId' | 'role'>,
): boolean {
  if (task.createdBy.organizationId !== actor.organizationId) {
    return false;
  }
  if (actor.role === UserRole.ADMIN) {
    return true;
  }
  return (
    task.assigneeId === actor.id ||
    task.assignments.some(a => a.employeeId === actor.id)
  );
}

function serializeTaskLinkSummary(
  link: VoiceNoteWithMarkers['taskLinks'][number],
) {
  return {
    id: link.id,
    voiceNoteId: link.voiceNoteId,
    taskId: link.taskId,
    taskTitle: link.task.title,
    taskStatus: link.task.status,
    taskPriority: link.task.priority,
    executionMode: link.task.executionMode,
    sourceTeamName: link.task.sourceTeamName,
    contextNote: link.contextNote,
    sharingStatus: link.sharingStatus,
    linkedAt: link.linkedAt.toISOString(),
    sharedAt: link.sharedAt ? link.sharedAt.toISOString() : null,
  };
}

function serializeVoiceNote(
  note: VoiceNoteWithMarkers,
  viewer?: Pick<ActiveActor, 'id' | 'organizationId' | 'role'>,
) {
  const isOwner = !viewer || note.ownerId === viewer.id;
  const visibleLinks = isOwner
    ? note.taskLinks
    : note.taskLinks.filter(
        link =>
          link.sharingStatus === VoiceNoteSharingStatus.SHARED &&
          isActorAuthorizedOnTaskShape(link.task, viewer),
      );
  const linkedTasks = visibleLinks.map(serializeTaskLinkSummary);
  const firstLinked = linkedTasks[0] ?? null;

  return {
    id: note.id,
    ownerId: note.ownerId,
    ownerName: note.owner?.fullName ?? null,
    isOwner,
    title: note.title,
    mimeType: note.mimeType,
    originalFilename: note.originalFilename,
    fileSizeBytes: note.fileSizeBytes,
    checksumSha256: note.checksumSha256,
    durationMs: note.durationMs,
    recordingStartedAt: note.recordingStartedAt.toISOString(),
    recordingEndedAt: note.recordingEndedAt
      ? note.recordingEndedAt.toISOString()
      : null,
    uploadStatus: note.uploadStatus,
    uploadError: note.uploadError,
    linkedTaskId: firstLinked?.taskId ?? null,
    linkedTaskCount: linkedTasks.length,
    sharedTaskCount: linkedTasks.filter(l => l.sharingStatus === 'SHARED').length,
    linkedTasks,
    markerCount: note.markers.length,
    markers: note.markers.map(serializeMarker),
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
  };
}

function serializeMarker(marker: {
  id: string;
  voiceNoteId: string;
  positionMs: number;
  label: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: marker.id,
    voiceNoteId: marker.voiceNoteId,
    positionMs: marker.positionMs,
    label: marker.label,
    createdAt: marker.createdAt.toISOString(),
    updatedAt: marker.updatedAt.toISOString(),
  };
}

async function getActiveActorOrThrow(userId: string): Promise<ActiveActor> {
  const actor = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      organizationId: true,
      role: true,
      isActive: true,
    },
  });
  if (!actor || !actor.isActive) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authenticated user not found or inactive');
  }
  return actor;
}

async function resolveVoiceNoteReadAccess(
  voiceNoteId: string,
  actor: ActiveActor,
): Promise<{ note: VoiceNoteWithMarkers; isOwner: boolean }> {
  const note = await prisma.voiceNote.findUnique({
    where: { id: voiceNoteId },
    include: VOICE_NOTE_WITH_MARKERS,
  });

  if (!note || note.deletedAt || note.uploadStatus === VoiceNoteUploadStatus.DELETED) {
    throw new AppError(404, 'NOT_FOUND', 'Voice note not found');
  }

  if (note.ownerId === actor.id) {
    return { note, isOwner: true };
  }

  // Non-owners may only access uploaded notes explicitly shared on a task they currently authorize on
  if (note.uploadStatus !== VoiceNoteUploadStatus.UPLOADED) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You do not have permission to access this private voice note',
    );
  }

  const hasSharedAuthorizedTask = note.taskLinks.some(
    link =>
      link.unlinkedAt === null &&
      link.sharingStatus === VoiceNoteSharingStatus.SHARED &&
      isActorAuthorizedOnTaskShape(link.task, actor),
  );

  if (!hasSharedAuthorizedTask) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You do not have permission to access this private voice note',
    );
  }

  return { note, isOwner: false };
}

async function assertTaskExistsAndAuthorized(taskId: string, actor: ActiveActor) {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      title: true,
      status: true,
      priority: true,
      executionMode: true,
      sourceTeamName: true,
      assigneeId: true,
      createdById: true,
      createdBy: {
        select: {
          id: true,
          organizationId: true,
          isActive: true,
          role: true,
        },
      },
      assignments: {
        where: { isActive: true },
        select: {
          employeeId: true,
          employee: { select: { id: true, isActive: true } },
        },
      },
    },
  });

  if (!task || task.createdBy.organizationId !== actor.organizationId) {
    throw new AppError(404, 'NOT_FOUND', 'Task not found');
  }

  if (!isActorAuthorizedOnTaskShape(task, actor)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You are not authorized to access this task',
    );
  }

  return task;
}

async function getOwnedVoiceNoteOrThrow(
  voiceNoteId: string,
  ownerId: string,
): Promise<VoiceNoteWithMarkers> {
  const note = await prisma.voiceNote.findUnique({
    where: { id: voiceNoteId },
    include: VOICE_NOTE_WITH_MARKERS,
  });

  if (!note || note.deletedAt || note.uploadStatus === VoiceNoteUploadStatus.DELETED) {
    throw new AppError(404, 'NOT_FOUND', 'Voice note not found');
  }

  // Strictly private to owner: Admins and other Employees cannot access another user's Voice Notes
  if (note.ownerId !== ownerId) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You do not have permission to access this private voice note',
    );
  }

  return note;
}

function validateMarkersWithinDuration(
  markers: Array<{ positionMs: number; label: string }>,
  durationMs: number,
): void {
  if (durationMs <= 0) return;
  for (const m of markers) {
    if (m.positionMs > durationMs) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `Marker "${m.label}" position (${m.positionMs}ms) exceeds recording duration (${durationMs}ms)`,
      );
    }
  }
}

export async function createVoiceNoteMetadata(
  input: CreateVoiceNoteInput,
  actorId: string,
  env: AppEnv,
) {
  const actor = await getActiveActorOrThrow(actorId);
  const normalizedMime = normalizeAudioMimeType(input.mimeType);
  const ext = getExtensionForAudioMime(normalizedMime);

  const startedAt = new Date(input.recordingStartedAt);
  const endedAt = input.recordingEndedAt ? new Date(input.recordingEndedAt) : null;
  if (Number.isNaN(startedAt.getTime()) || (endedAt && Number.isNaN(endedAt.getTime()))) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid recording timestamps');
  }
  if (endedAt && endedAt.getTime() < startedAt.getTime()) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Recording end time must not be before start time',
    );
  }

  if (input.markers && input.markers.length > 0) {
    validateMarkersWithinDuration(input.markers, input.durationMs);
  }

  const note = await prisma.$transaction(async tx => {
    if (input.clientRequestId) {
      const existing = await tx.voiceNote.findUnique({
        where: { clientRequestId: input.clientRequestId },
        include: VOICE_NOTE_WITH_MARKERS,
      });
      if (existing) {
        if (existing.ownerId !== actor.id) {
          throw new AppError(403, 'FORBIDDEN', 'Conflict on clientRequestId ownership');
        }
        return existing;
      }
    }

    const generatedId = crypto.randomUUID();
    const storageKey = `${actor.id}/${generatedId}.${ext}`;

    return tx.voiceNote.create({
      data: {
        id: generatedId,
        organizationId: actor.organizationId,
        ownerId: actor.id,
        title: input.title,
        storageKey,
        originalFilename: input.originalFilename ?? `${generatedId}.${ext}`,
        mimeType: normalizedMime,
        durationMs: input.durationMs,
        recordingStartedAt: startedAt,
        recordingEndedAt: endedAt,
        uploadStatus: VoiceNoteUploadStatus.PENDING_UPLOAD,
        clientRequestId: input.clientRequestId ?? null,
        ...(input.markers && input.markers.length > 0
          ? {
              markers: {
                create: input.markers.map(m => ({
                  ownerId: actor.id,
                  positionMs: m.positionMs,
                  label: m.label,
                })),
              },
            }
          : {}),
      },
      include: VOICE_NOTE_WITH_MARKERS,
    });
  });

  const uploadTicket = signVoiceToken(
    { purpose: 'upload', voiceNoteId: note.id, ownerId: actor.id },
    env.VOICE_SIGNED_URL_TTL_SECONDS,
    env,
  );

  return {
    voiceNote: serializeVoiceNote(note),
    upload: {
      uploadToken: uploadTicket.token,
      expiresAt: uploadTicket.expiresAt,
      uploadUrl: `${env.API_PREFIX}/voice-notes/${note.id}/upload`,
      completeUrl: `${env.API_PREFIX}/voice-notes/${note.id}/complete`,
      maxFileBytes: env.VOICE_MAX_FILE_BYTES,
    },
  };
}

export async function initiateVoiceNoteUpload(
  voiceNoteId: string,
  actorId: string,
  env: AppEnv,
) {
  const actor = await getActiveActorOrThrow(actorId);
  const note = await getOwnedVoiceNoteOrThrow(voiceNoteId, actor.id);

  if (note.uploadStatus === VoiceNoteUploadStatus.UPLOADED) {
    throw new AppError(
      409,
      'CONFLICT',
      'Voice note audio has already been uploaded and verified',
    );
  }

  const updated = await prisma.voiceNote.update({
    where: { id: note.id },
    data: {
      uploadStatus: VoiceNoteUploadStatus.PENDING_UPLOAD,
      uploadError: null,
    },
    include: VOICE_NOTE_WITH_MARKERS,
  });

  const uploadTicket = signVoiceToken(
    { purpose: 'upload', voiceNoteId: note.id, ownerId: actor.id },
    env.VOICE_SIGNED_URL_TTL_SECONDS,
    env,
  );

  return {
    voiceNote: serializeVoiceNote(updated),
    upload: {
      uploadToken: uploadTicket.token,
      expiresAt: uploadTicket.expiresAt,
      uploadUrl: `${env.API_PREFIX}/voice-notes/${note.id}/upload`,
      completeUrl: `${env.API_PREFIX}/voice-notes/${note.id}/complete`,
      maxFileBytes: env.VOICE_MAX_FILE_BYTES,
    },
  };
}

export async function uploadVoiceNoteBinary(
  voiceNoteId: string,
  actorId: string,
  bodyBuffer: Buffer,
  contentTypeHeader: string | undefined,
  uploadTokenHeader: string | undefined,
  env: AppEnv,
  storage: VoiceAudioStorageAdapter = createVoiceAudioStorage(env),
) {
  const actor = await getActiveActorOrThrow(actorId);
  const note = await getOwnedVoiceNoteOrThrow(voiceNoteId, actor.id);

  if (uploadTokenHeader) {
    const tokenPayload = verifyVoiceToken(uploadTokenHeader, 'upload', note.id, env);
    if (tokenPayload.ownerId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Upload token owner mismatch');
    }
  }

  if (!Buffer.isBuffer(bodyBuffer) || bodyBuffer.length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Audio payload cannot be empty');
  }
  if (bodyBuffer.length > env.VOICE_MAX_FILE_BYTES) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Audio file exceeds maximum size of ${env.VOICE_MAX_FILE_BYTES} bytes`,
    );
  }

  const effectiveMime = contentTypeHeader
    ? normalizeAudioMimeType(contentTypeHeader)
    : note.mimeType;

  try {
    validateAudioBufferSignature(bodyBuffer, effectiveMime);
  } catch (err) {
    await prisma.voiceNote.update({
      where: { id: note.id },
      data: {
        uploadStatus: VoiceNoteUploadStatus.FAILED,
        uploadError: err instanceof Error ? err.message : 'Invalid audio payload',
      },
    });
    throw err;
  }

  // Enforce per-user private audio storage quota (excluding current note if replacing partial/failed)
  const usageAgg = await prisma.voiceNote.aggregate({
    where: {
      ownerId: actor.id,
      deletedAt: null,
      id: { not: note.id },
      uploadStatus: { in: [VoiceNoteUploadStatus.UPLOADED, VoiceNoteUploadStatus.UPLOADING] },
    },
    _sum: { fileSizeBytes: true },
  });
  const usedBytes = usageAgg._sum.fileSizeBytes ?? 0;
  if (usedBytes + bodyBuffer.length > env.VOICE_USER_QUOTA_BYTES) {
    await prisma.voiceNote.update({
      where: { id: note.id },
      data: {
        uploadStatus: VoiceNoteUploadStatus.FAILED,
        uploadError: 'Personal voice notes storage quota exceeded',
      },
    });
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Voice notes storage quota exceeded. Delete older voice notes to free space.',
    );
  }

  // If retrying after FAILED or previous partial, ensure status moves to UPLOADING and write atomically
  await prisma.voiceNote.update({
    where: { id: note.id },
    data: {
      uploadStatus: VoiceNoteUploadStatus.UPLOADING,
      uploadError: null,
    },
  });

  try {
    const ext = getExtensionForAudioMime(effectiveMime);
    const storageKey = `${actor.id}/${note.id}.${ext}`;
    const stored = await storage.putObject(storageKey, bodyBuffer);

    const updated = await prisma.voiceNote.update({
      where: { id: note.id },
      data: {
        storageKey,
        mimeType: effectiveMime,
        fileSizeBytes: stored.sizeBytes,
        checksumSha256: stored.checksumSha256,
        uploadStatus: VoiceNoteUploadStatus.UPLOADING,
        uploadError: null,
      },
      include: VOICE_NOTE_WITH_MARKERS,
    });

    return {
      voiceNote: serializeVoiceNote(updated),
      stored,
    };
  } catch (err) {
    await prisma.voiceNote.update({
      where: { id: note.id },
      data: {
        uploadStatus: VoiceNoteUploadStatus.FAILED,
        uploadError: err instanceof Error ? err.message : 'Storage write failed',
      },
    });
    throw err;
  }
}

export async function completeVoiceNoteUpload(
  voiceNoteId: string,
  input: CompleteVoiceUploadInput,
  actorId: string,
  env: AppEnv,
  storage: VoiceAudioStorageAdapter = createVoiceAudioStorage(env),
) {
  const actor = await getActiveActorOrThrow(actorId);
  const note = await getOwnedVoiceNoteOrThrow(voiceNoteId, actor.id);

  // Idempotent replay when already UPLOADED
  if (note.uploadStatus === VoiceNoteUploadStatus.UPLOADED) {
    return { voiceNote: serializeVoiceNote(note) };
  }

  const objStat = await storage.statObject(note.storageKey);
  if (!objStat || objStat.sizeBytes <= 0) {
    await prisma.voiceNote.update({
      where: { id: note.id },
      data: {
        uploadStatus: VoiceNoteUploadStatus.FAILED,
        uploadError: 'Audio file missing in storage during upload completion',
      },
    });
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Audio file has not been uploaded cleanly yet',
    );
  }

  const finalDurationMs = input.durationMs ?? note.durationMs;
  const finalEndedAt = input.recordingEndedAt
    ? new Date(input.recordingEndedAt)
    : note.recordingEndedAt;
  if (finalEndedAt && finalEndedAt.getTime() < note.recordingStartedAt.getTime()) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Recording end time must not be earlier than start time',
    );
  }

  if (input.markers && input.markers.length > 0) {
    validateMarkersWithinDuration(input.markers, finalDurationMs);
  }

  const updated = await prisma.$transaction(async tx => {
    if (input.markers && input.markers.length > 0) {
      await tx.voiceNoteMarker.deleteMany({ where: { voiceNoteId: note.id } });
      await tx.voiceNoteMarker.createMany({
        data: input.markers.map(m => ({
          voiceNoteId: note.id,
          ownerId: actor.id,
          positionMs: m.positionMs,
          label: m.label,
        })),
      });
    } else if (finalDurationMs > 0) {
      validateMarkersWithinDuration(note.markers, finalDurationMs);
    }

    return tx.voiceNote.update({
      where: { id: note.id },
      data: {
        ...(input.title ? { title: input.title } : {}),
        durationMs: finalDurationMs,
        ...(finalEndedAt ? { recordingEndedAt: finalEndedAt } : {}),
        fileSizeBytes: objStat.sizeBytes,
        uploadStatus: VoiceNoteUploadStatus.UPLOADED,
        uploadError: null,
      },
      include: VOICE_NOTE_WITH_MARKERS,
    });
  });

  return { voiceNote: serializeVoiceNote(updated) };
}

export async function listMyVoiceNotes(query: ListVoiceNotesQuery, actorId: string) {
  const actor = await getActiveActorOrThrow(actorId);

  const where: Prisma.VoiceNoteWhereInput = {
    ownerId: actor.id,
    deletedAt: null,
    uploadStatus: { not: VoiceNoteUploadStatus.DELETED },
  };

  if (query.uploadStatus && query.uploadStatus !== 'ALL') {
    where.uploadStatus = query.uploadStatus;
  }

  if (query.linkFilter === 'LINKED') {
    where.taskLinks = { some: { unlinkedAt: null } };
  } else if (query.linkFilter === 'UNLINKED') {
    where.taskLinks = { none: { unlinkedAt: null } };
  } else if (query.linkFilter === 'SHARED') {
    where.taskLinks = {
      some: { unlinkedAt: null, sharingStatus: VoiceNoteSharingStatus.SHARED },
    };
  } else if (query.linkFilter === 'PRIVATE') {
    where.taskLinks = {
      none: { unlinkedAt: null, sharingStatus: VoiceNoteSharingStatus.SHARED },
    };
  }

  if (query.search && query.search.trim().length > 0) {
    const q = query.search.trim();
    where.OR = [
      { title: { contains: q, mode: 'insensitive' } },
      {
        markers: {
          some: {
            label: { contains: q, mode: 'insensitive' },
          },
        },
      },
    ];
  }

  if (query.fromDate || query.toDate) {
    where.recordingStartedAt = {
      ...(query.fromDate ? { gte: new Date(`${query.fromDate}T00:00:00.000Z`) } : {}),
      ...(query.toDate ? { lte: new Date(`${query.toDate}T23:59:59.999Z`) } : {}),
    };
  }

  const skip = (query.page - 1) * query.limit;
  const [total, items] = await Promise.all([
    prisma.voiceNote.count({ where }),
    prisma.voiceNote.findMany({
      where,
      orderBy: [{ recordingStartedAt: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: query.limit,
      include: VOICE_NOTE_WITH_MARKERS,
    }),
  ]);

  return {
    items: items.map(item => serializeVoiceNote(item, actor)),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      hasMore: skip + items.length < total,
    },
  };
}

export async function getVoiceNoteDetails(voiceNoteId: string, actorId: string) {
  const actor = await getActiveActorOrThrow(actorId);
  const { note } = await resolveVoiceNoteReadAccess(voiceNoteId, actor);
  return { voiceNote: serializeVoiceNote(note, actor) };
}

export async function updateVoiceNoteTitle(
  voiceNoteId: string,
  input: UpdateVoiceNoteInput,
  actorId: string,
) {
  const actor = await getActiveActorOrThrow(actorId);
  const existing = await getOwnedVoiceNoteOrThrow(voiceNoteId, actor.id);

  const updated = await prisma.voiceNote.update({
    where: { id: existing.id },
    data: { title: input.title },
    include: VOICE_NOTE_WITH_MARKERS,
  });

  return { voiceNote: serializeVoiceNote(updated) };
}

export async function getVoiceNotePlaybackUrl(
  voiceNoteId: string,
  actorId: string,
  env: AppEnv,
  storage: VoiceAudioStorageAdapter = createVoiceAudioStorage(env),
) {
  const actor = await getActiveActorOrThrow(actorId);
  const { note } = await resolveVoiceNoteReadAccess(voiceNoteId, actor);

  if (note.uploadStatus !== VoiceNoteUploadStatus.UPLOADED) {
    throw new AppError(
      400,
      'INVALID_STATE_TRANSITION',
      'Voice note audio has not finished uploading yet',
    );
  }

  const stat = await storage.statObject(note.storageKey);
  if (!stat) {
    throw new AppError(404, 'NOT_FOUND', 'Voice audio file missing in storage');
  }

  const signed = signVoiceToken(
    { purpose: 'stream', voiceNoteId: note.id, ownerId: actor.id },
    env.VOICE_SIGNED_URL_TTL_SECONDS,
    env,
  );

  return {
    playbackUrl: `${env.API_PREFIX}/voice-notes/${note.id}/stream?token=${encodeURIComponent(signed.token)}`,
    expiresAt: signed.expiresAt,
    mimeType: note.mimeType,
    fileSizeBytes: stat.sizeBytes,
    durationMs: note.durationMs,
  };
}

export async function resolveVoiceNoteStreamContext(
  voiceNoteId: string,
  authUserId: string | undefined,
  signedToken: string | undefined,
  env: AppEnv,
  storage: VoiceAudioStorageAdapter = createVoiceAudioStorage(env),
) {
  let effectiveViewerId: string | undefined = authUserId;
  if (signedToken) {
    const verified = verifyVoiceToken(signedToken, 'stream', voiceNoteId, env);
    effectiveViewerId = verified.ownerId;
  }
  if (!effectiveViewerId) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication or signed playback token required');
  }

  const actor = await getActiveActorOrThrow(effectiveViewerId);
  const { note } = await resolveVoiceNoteReadAccess(voiceNoteId, actor);

  if (note.uploadStatus !== VoiceNoteUploadStatus.UPLOADED) {
    throw new AppError(404, 'NOT_FOUND', 'Voice note audio is not available for playback');
  }

  const stat = await storage.statObject(note.storageKey);
  if (!stat) {
    throw new AppError(404, 'NOT_FOUND', 'Voice audio object not found');
  }

  return {
    storage,
    storageKey: note.storageKey,
    mimeType: note.mimeType,
    totalBytes: stat.sizeBytes,
  };
}

export async function addVoiceNoteMarker(
  voiceNoteId: string,
  input: CreateVoiceMarkerInput,
  actorId: string,
) {
  const actor = await getActiveActorOrThrow(actorId);
  const note = await getOwnedVoiceNoteOrThrow(voiceNoteId, actor.id);

  if (note.durationMs > 0 && input.positionMs > note.durationMs) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Marker position (${input.positionMs}ms) exceeds recording duration (${note.durationMs}ms)`,
    );
  }

  const marker = await prisma.voiceNoteMarker.create({
    data: {
      voiceNoteId: note.id,
      ownerId: actor.id,
      positionMs: input.positionMs,
      label: input.label,
    },
  });

  return { marker: serializeMarker(marker) };
}

export async function updateVoiceNoteMarker(
  voiceNoteId: string,
  markerId: string,
  input: UpdateVoiceMarkerInput,
  actorId: string,
) {
  const actor = await getActiveActorOrThrow(actorId);
  const note = await getOwnedVoiceNoteOrThrow(voiceNoteId, actor.id);

  const existing = await prisma.voiceNoteMarker.findFirst({
    where: { id: markerId, voiceNoteId: note.id, ownerId: actor.id },
  });
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Timestamp marker not found');
  }

  if (
    input.positionMs !== undefined &&
    note.durationMs > 0 &&
    input.positionMs > note.durationMs
  ) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Marker position (${input.positionMs}ms) exceeds recording duration (${note.durationMs}ms)`,
    );
  }

  const updated = await prisma.voiceNoteMarker.update({
    where: { id: existing.id },
    data: {
      ...(input.label !== undefined ? { label: input.label } : {}),
      ...(input.positionMs !== undefined ? { positionMs: input.positionMs } : {}),
    },
  });

  return { marker: serializeMarker(updated) };
}

export async function deleteVoiceNoteMarker(
  voiceNoteId: string,
  markerId: string,
  actorId: string,
) {
  const actor = await getActiveActorOrThrow(actorId);
  const note = await getOwnedVoiceNoteOrThrow(voiceNoteId, actor.id);

  const existing = await prisma.voiceNoteMarker.findFirst({
    where: { id: markerId, voiceNoteId: note.id, ownerId: actor.id },
  });
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Timestamp marker not found');
  }

  await prisma.voiceNoteMarker.delete({ where: { id: existing.id } });
  return { deletedMarkerId: existing.id };
}

export async function deleteVoiceNote(
  voiceNoteId: string,
  actorId: string,
  env: AppEnv,
  storage: VoiceAudioStorageAdapter = createVoiceAudioStorage(env),
) {
  const actor = await getActiveActorOrThrow(actorId);
  const note = await getOwnedVoiceNoteOrThrow(voiceNoteId, actor.id);
  const now = new Date();

  await prisma.voiceNote.update({
    where: { id: note.id },
    data: {
      deletedAt: now,
      uploadStatus: VoiceNoteUploadStatus.DELETED,
    },
  });

  // Delete binary object from private storage outside DB transaction
  await storage.deleteObject(note.storageKey);

  return { deletedVoiceNoteId: note.id, deletedAt: now.toISOString() };
}

// ============================================================================
// Prompt 2: Task Linking, Controlled Sharing, Notifications & Audit
// ============================================================================

export async function listLinkableTasksForVoiceNote(
  voiceNoteId: string,
  search: string | undefined,
  actorId: string,
) {
  const actor = await getActiveActorOrThrow(actorId);
  const note = await getOwnedVoiceNoteOrThrow(voiceNoteId, actor.id);

  const activeLinkedTaskIds = new Set(note.taskLinks.map(l => l.taskId));
  const cleanSearch = search?.trim();

  const where: Prisma.TaskWhereInput = {
    createdBy: { organizationId: actor.organizationId },
    status: { not: 'CANCELLED' },
    ...(actor.role === UserRole.EMPLOYEE
      ? {
          OR: [
            { assigneeId: actor.id },
            { assignments: { some: { employeeId: actor.id, isActive: true } } },
          ],
        }
      : {}),
    ...(cleanSearch
      ? {
          AND: [
            {
              OR: [
                { title: { contains: cleanSearch, mode: 'insensitive' } },
                { sourceTeamName: { contains: cleanSearch, mode: 'insensitive' } },
              ],
            },
          ],
        }
      : {}),
  };

  const tasks = await prisma.task.findMany({
    where,
    orderBy: [{ updatedAt: 'desc' }],
    take: 40,
    select: {
      id: true,
      title: true,
      status: true,
      priority: true,
      executionMode: true,
      sourceTeamName: true,
      submissionDeadline: true,
    },
  });

  return {
    tasks: tasks.map(t => ({
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      executionMode: t.executionMode,
      sourceTeamName: t.sourceTeamName,
      submissionDeadline: t.submissionDeadline.toISOString(),
      alreadyLinked: activeLinkedTaskIds.has(t.id),
    })),
  };
}

export async function linkVoiceNoteToTask(
  voiceNoteId: string,
  input: LinkVoiceNoteTaskInput,
  actorId: string,
) {
  const actor = await getActiveActorOrThrow(actorId);
  const note = await getOwnedVoiceNoteOrThrow(voiceNoteId, actor.id);
  const task = await assertTaskExistsAndAuthorized(input.taskId, actor);

  const existingActive = await prisma.voiceNoteTaskLink.findFirst({
    where: {
      voiceNoteId: note.id,
      taskId: task.id,
      unlinkedAt: null,
    },
  });

  if (existingActive) {
    throw new AppError(
      409,
      'CONFLICT',
      'Voice note is already linked to this task',
    );
  }

  const now = new Date();
  const contextNote =
    input.contextNote && input.contextNote.trim().length > 0
      ? input.contextNote.trim()
      : null;

  const created = await prisma.$transaction(async tx => {
    const link = await tx.voiceNoteTaskLink.create({
      data: {
        voiceNoteId: note.id,
        taskId: task.id,
        linkedById: actor.id,
        contextNote,
        sharingStatus: VoiceNoteSharingStatus.PRIVATE,
        linkedAt: now,
      },
      include: {
        task: {
          select: {
            id: true,
            title: true,
            status: true,
            priority: true,
            executionMode: true,
            sourceTeamName: true,
            assigneeId: true,
            createdById: true,
            createdBy: { select: { organizationId: true } },
            assignments: {
              where: { isActive: true },
              select: { employeeId: true },
            },
          },
        },
      },
    });

    await tx.voiceNoteAuditEvent.create({
      data: {
        voiceNoteId: note.id,
        taskId: task.id,
        actorId: actor.id,
        action: VoiceNoteAuditAction.LINKED,
        nextStatus: VoiceNoteSharingStatus.PRIVATE,
        metadata: {
          taskTitle: task.title,
          hasContextNote: Boolean(contextNote),
        },
      },
    });

    return link;
  });

  return { link: serializeTaskLinkSummary(created) };
}

export async function getVoiceNoteTaskLinks(
  voiceNoteId: string,
  actorId: string,
) {
  const actor = await getActiveActorOrThrow(actorId);
  const note = await getOwnedVoiceNoteOrThrow(voiceNoteId, actor.id);

  const auditRows = await prisma.voiceNoteAuditEvent.findMany({
    where: { voiceNoteId: note.id },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: {
      actor: { select: { id: true, fullName: true } },
      task: { select: { id: true, title: true } },
    },
  });

  return {
    links: note.taskLinks.map(serializeTaskLinkSummary),
    auditEvents: auditRows.map(ev => ({
      id: ev.id,
      voiceNoteId: ev.voiceNoteId,
      taskId: ev.taskId,
      taskTitle: ev.task?.title ?? null,
      actorId: ev.actorId,
      actorName: ev.actor.fullName,
      action: ev.action,
      previousStatus: ev.previousStatus,
      nextStatus: ev.nextStatus,
      metadata: ev.metadata,
      createdAt: ev.createdAt.toISOString(),
    })),
  };
}

export async function updateVoiceNoteTaskContext(
  voiceNoteId: string,
  taskId: string,
  input: UpdateVoiceNoteTaskContextInput,
  actorId: string,
) {
  const actor = await getActiveActorOrThrow(actorId);
  const note = await getOwnedVoiceNoteOrThrow(voiceNoteId, actor.id);

  const existing = await prisma.voiceNoteTaskLink.findFirst({
    where: {
      voiceNoteId: note.id,
      taskId,
      unlinkedAt: null,
    },
  });

  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Active task link not found');
  }

  const nextContext =
    input.contextNote && input.contextNote.trim().length > 0
      ? input.contextNote.trim()
      : null;

  const updated = await prisma.$transaction(async tx => {
    const link = await tx.voiceNoteTaskLink.update({
      where: { id: existing.id },
      data: { contextNote: nextContext },
      include: {
        task: {
          select: {
            id: true,
            title: true,
            status: true,
            priority: true,
            executionMode: true,
            sourceTeamName: true,
            assigneeId: true,
            createdById: true,
            createdBy: { select: { organizationId: true } },
            assignments: {
              where: { isActive: true },
              select: { employeeId: true },
            },
          },
        },
      },
    });

    await tx.voiceNoteAuditEvent.create({
      data: {
        voiceNoteId: note.id,
        taskId,
        actorId: actor.id,
        action: VoiceNoteAuditAction.CONTEXT_UPDATED,
        previousStatus: existing.sharingStatus,
        nextStatus: existing.sharingStatus,
        metadata: { hasContextNote: Boolean(nextContext) },
      },
    });

    return link;
  });

  return { link: serializeTaskLinkSummary(updated) };
}

export async function unlinkVoiceNoteFromTask(
  voiceNoteId: string,
  taskId: string,
  actorId: string,
) {
  const actor = await getActiveActorOrThrow(actorId);
  const note = await getOwnedVoiceNoteOrThrow(voiceNoteId, actor.id);

  const existing = await prisma.voiceNoteTaskLink.findFirst({
    where: {
      voiceNoteId: note.id,
      taskId,
      unlinkedAt: null,
    },
  });

  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Active task link not found');
  }

  const now = new Date();
  const nextStatus =
    existing.sharingStatus === VoiceNoteSharingStatus.SHARED
      ? VoiceNoteSharingStatus.REVOKED
      : existing.sharingStatus;

  await prisma.$transaction(async tx => {
    await tx.voiceNoteTaskLink.update({
      where: { id: existing.id },
      data: {
        unlinkedAt: now,
        sharingStatus: nextStatus,
      },
    });

    await tx.voiceNoteAuditEvent.create({
      data: {
        voiceNoteId: note.id,
        taskId,
        actorId: actor.id,
        action: VoiceNoteAuditAction.UNLINKED,
        previousStatus: existing.sharingStatus,
        nextStatus,
      },
    });
  });

  return {
    unlinkedTaskId: taskId,
    voiceNoteId: note.id,
    unlinkedAt: now.toISOString(),
  };
}

export async function updateVoiceNoteTaskSharing(
  voiceNoteId: string,
  taskId: string,
  input: UpdateVoiceNoteTaskSharingInput,
  actorId: string,
) {
  const actor = await getActiveActorOrThrow(actorId);
  const note = await getOwnedVoiceNoteOrThrow(voiceNoteId, actor.id);
  const task = await assertTaskExistsAndAuthorized(taskId, actor);

  const existing = await prisma.voiceNoteTaskLink.findFirst({
    where: {
      voiceNoteId: note.id,
      taskId: task.id,
      unlinkedAt: null,
    },
  });

  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Active task link not found');
  }

  const targetStatus =
    input.sharingStatus === 'SHARED'
      ? VoiceNoteSharingStatus.SHARED
      : VoiceNoteSharingStatus.PRIVATE;

  if (targetStatus === VoiceNoteSharingStatus.SHARED) {
    if (note.uploadStatus !== VoiceNoteUploadStatus.UPLOADED) {
      throw new AppError(
        400,
        'INVALID_STATE_TRANSITION',
        'Voice note audio must finish uploading before it can be shared',
      );
    }
  }

  const now = new Date();
  const isTransition = existing.sharingStatus !== targetStatus;

  const updated = await prisma.$transaction(async tx => {
    const link = await tx.voiceNoteTaskLink.update({
      where: { id: existing.id },
      data: {
        sharingStatus: targetStatus,
        sharedAt:
          targetStatus === VoiceNoteSharingStatus.SHARED ? now : null,
      },
      include: {
        task: {
          select: {
            id: true,
            title: true,
            status: true,
            priority: true,
            executionMode: true,
            sourceTeamName: true,
            assigneeId: true,
            createdById: true,
            createdBy: { select: { organizationId: true } },
            assignments: {
              where: { isActive: true },
              select: { employeeId: true },
            },
          },
        },
      },
    });

    if (isTransition) {
      await tx.voiceNoteAuditEvent.create({
        data: {
          voiceNoteId: note.id,
          taskId: task.id,
          actorId: actor.id,
          action:
            targetStatus === VoiceNoteSharingStatus.SHARED
              ? VoiceNoteAuditAction.SHARED
              : VoiceNoteAuditAction.REVOKED,
          previousStatus: existing.sharingStatus,
          nextStatus: targetStatus,
        },
      });

      if (targetStatus === VoiceNoteSharingStatus.SHARED) {
        // Notify currently authorized task participants (excluding owner, no audio/URLs)
        const recipientIds = new Set<string>();
        if (task.assigneeId && task.assigneeId !== actor.id) {
          recipientIds.add(task.assigneeId);
        }
        for (const a of task.assignments) {
          if (a.employee.isActive && a.employeeId !== actor.id) {
            recipientIds.add(a.employeeId);
          }
        }
        if (
          task.createdBy.isActive &&
          task.createdById !== actor.id &&
          task.createdBy.role === UserRole.ADMIN
        ) {
          recipientIds.add(task.createdById);
        }

        const stamp = now.getTime();
        for (const recipientId of recipientIds) {
          await enqueueNotification(tx, {
            userId: recipientId,
            taskId: task.id,
            type: NotificationType.VOICE_NOTE_SHARED,
            title: 'Voice Note Shared',
            body: `An audio note has been shared with your task: ${task.title}.`,
            dedupKey: `voice-share:${existing.id}:${stamp}:${recipientId}`,
            taskTitle: task.title,
            targetScreen: 'TaskDetails',
            sendEmail: false,
          });
        }
      }
    }

    return link;
  });

  return { link: serializeTaskLinkSummary(updated) };
}

export async function listTaskVoiceNotes(taskId: string, actorId: string) {
  const actor = await getActiveActorOrThrow(actorId);
  const task = await assertTaskExistsAndAuthorized(taskId, actor);

  const links = await prisma.voiceNoteTaskLink.findMany({
    where: {
      taskId: task.id,
      unlinkedAt: null,
      voiceNote: {
        deletedAt: null,
        uploadStatus: { not: VoiceNoteUploadStatus.DELETED },
      },
      OR: [
        {
          sharingStatus: VoiceNoteSharingStatus.SHARED,
          voiceNote: { uploadStatus: VoiceNoteUploadStatus.UPLOADED },
        },
        {
          voiceNote: { ownerId: actor.id },
        },
      ],
    },
    orderBy: [{ sharedAt: 'desc' }, { linkedAt: 'desc' }],
    include: {
      voiceNote: {
        include: {
          owner: { select: { id: true, fullName: true } },
          markers: { orderBy: [{ positionMs: 'asc' }, { createdAt: 'asc' }] },
        },
      },
    },
  });

  return {
    voiceNotes: links.map(link => ({
      linkId: link.id,
      taskId: link.taskId,
      contextNote: link.contextNote,
      sharingStatus: link.sharingStatus,
      linkedAt: link.linkedAt.toISOString(),
      sharedAt: link.sharedAt ? link.sharedAt.toISOString() : null,
      voiceNote: {
        id: link.voiceNote.id,
        title: link.voiceNote.title,
        ownerId: link.voiceNote.ownerId,
        ownerName: link.voiceNote.owner.fullName,
        isOwner: link.voiceNote.ownerId === actor.id,
        durationMs: link.voiceNote.durationMs,
        recordingStartedAt: link.voiceNote.recordingStartedAt.toISOString(),
        uploadStatus: link.voiceNote.uploadStatus,
        markerCount: link.voiceNote.markers.length,
        markers: link.voiceNote.markers.map(serializeMarker),
      },
    })),
  };
}
