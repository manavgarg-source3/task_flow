import express, { NextFunction, Request, Response, Router } from 'express';
import { AppEnv } from '../../config/env';
import {
  createAuthenticateJwt,
  requirePasswordChanged,
} from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';
import {
  completeVoiceUploadSchema,
  createVoiceMarkerSchema,
  createVoiceNoteSchema,
  linkVoiceNoteTaskSchema,
  listLinkableTasksQuerySchema,
  listVoiceNotesQuerySchema,
  taskVoiceNotesParamsSchema,
  updateVoiceMarkerSchema,
  updateVoiceNoteSchema,
  updateVoiceNoteTaskContextSchema,
  updateVoiceNoteTaskSharingSchema,
  voiceMarkerParamsSchema,
  voiceNoteIdParamSchema,
  voiceNoteTaskParamsSchema,
} from './voiceNotes.schema';
import {
  addVoiceNoteMarker,
  completeVoiceNoteUpload,
  createVoiceNoteMetadata,
  deleteVoiceNote,
  deleteVoiceNoteMarker,
  getVoiceNoteDetails,
  getVoiceNotePlaybackUrl,
  getVoiceNoteTaskLinks,
  initiateVoiceNoteUpload,
  linkVoiceNoteToTask,
  listLinkableTasksForVoiceNote,
  listMyVoiceNotes,
  listTaskVoiceNotes,
  resolveVoiceNoteStreamContext,
  unlinkVoiceNoteFromTask,
  updateVoiceNoteMarker,
  updateVoiceNoteTaskContext,
  updateVoiceNoteTaskSharing,
  updateVoiceNoteTitle,
  uploadVoiceNoteBinary,
} from './voiceNotes.service';

function parseVoiceNoteId(params: Record<string, unknown>): string {
  const parsed = voiceNoteIdParamSchema.safeParse(params);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid voice note ID');
  }
  return parsed.data.id;
}

function parseMarkerParams(params: Record<string, unknown>): {
  id: string;
  markerId: string;
} {
  const parsed = voiceMarkerParamsSchema.safeParse(params);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid voice note or marker ID');
  }
  return parsed.data;
}

function parseVoiceNoteTaskParams(params: Record<string, unknown>): {
  id: string;
  taskId: string;
} {
  const parsed = voiceNoteTaskParamsSchema.safeParse(params);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid voice note or task ID');
  }
  return parsed.data;
}

export function createVoiceNotesRouter(env: AppEnv): Router {
  const router = Router();
  const authenticateJwt = createAuthenticateJwt(env);

  // Stream endpoint accepts either short-lived signed ?token= OR Bearer JWT auth
  router.get(
    '/voice-notes/:id/stream',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseVoiceNoteId(req.params);
        const signedToken =
          typeof req.query.token === 'string' && req.query.token.trim().length > 0
            ? req.query.token.trim()
            : undefined;

        if (!signedToken) {
          // Run standard JWT + password-change gate if no signed stream ticket is supplied
          await new Promise<void>((resolve, reject) => {
            authenticateJwt(req, res, (err?: unknown) => {
              if (err) return reject(err);
              requirePasswordChanged(req, res, (err2?: unknown) => {
                if (err2) return reject(err2);
                resolve();
              });
            });
          });
        }

        const ctx = await resolveVoiceNoteStreamContext(
          id,
          req.auth?.userId,
          signedToken,
          env,
        );

        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Type', ctx.mimeType);
        res.setHeader('Cache-Control', 'private, no-store');

        const rangeHeader = req.headers.range;
        if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
          const [rawStart, rawEnd] = rangeHeader.replace('bytes=', '').split('-');
          const start = rawStart ? Number(rawStart) : 0;
          const end = rawEnd ? Number(rawEnd) : ctx.totalBytes - 1;
          if (
            !Number.isInteger(start) ||
            !Number.isInteger(end) ||
            start < 0 ||
            end < start ||
            end >= ctx.totalBytes
          ) {
            res.status(416).setHeader('Content-Range', `bytes */${ctx.totalBytes}`).end();
            return;
          }
          const chunkSize = end - start + 1;
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${ctx.totalBytes}`);
          res.setHeader('Content-Length', String(chunkSize));
          const stream = ctx.storage.openReadStream(ctx.storageKey, { start, end });
          stream.on('error', err => next(err));
          stream.pipe(res);
          return;
        }

        res.status(200);
        res.setHeader('Content-Length', String(ctx.totalBytes));
        const stream = ctx.storage.openReadStream(ctx.storageKey);
        stream.on('error', err => next(err));
        stream.pipe(res);
      } catch (err) {
        next(err);
      }
    },
  );

  // All remaining Voice Notes routes require authenticated JWT + changed initial password
  router.use('/voice-notes', authenticateJwt, requirePasswordChanged);

  router.post(
    '/voice-notes',
    validateBody(createVoiceNoteSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await createVoiceNoteMetadata(req.body, req.auth!.userId, env);
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/voice-notes',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = listVoiceNotesQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid voice notes query parameters');
        }
        const result = await listMyVoiceNotes(parsed.data, req.auth!.userId);
        sendSuccess(res, { voiceNotes: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/voice-notes/:id',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseVoiceNoteId(req.params);
        const result = await getVoiceNoteDetails(id, req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/voice-notes/:id',
    validateBody(updateVoiceNoteSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseVoiceNoteId(req.params);
        const result = await updateVoiceNoteTitle(id, req.body, req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/voice-notes/:id/upload/initiate',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseVoiceNoteId(req.params);
        const result = await initiateVoiceNoteUpload(id, req.auth!.userId, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/voice-notes/:id/upload',
    express.raw({
      type: () => true,
      limit: env.VOICE_MAX_FILE_BYTES,
    }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseVoiceNoteId(req.params);
        const rawHeader = req.headers['x-voice-upload-token'];
        const uploadToken =
          typeof rawHeader === 'string' && rawHeader.trim().length > 0
            ? rawHeader.trim()
            : undefined;
        const result = await uploadVoiceNoteBinary(
          id,
          req.auth!.userId,
          req.body as Buffer,
          req.headers['content-type'],
          uploadToken,
          env,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/voice-notes/:id/complete',
    validateBody(completeVoiceUploadSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseVoiceNoteId(req.params);
        const result = await completeVoiceNoteUpload(
          id,
          req.body,
          req.auth!.userId,
          env,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/voice-notes/:id/playback-url',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseVoiceNoteId(req.params);
        const result = await getVoiceNotePlaybackUrl(id, req.auth!.userId, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/voice-notes/:id/markers',
    validateBody(createVoiceMarkerSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseVoiceNoteId(req.params);
        const result = await addVoiceNoteMarker(id, req.body, req.auth!.userId);
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/voice-notes/:id/markers/:markerId',
    validateBody(updateVoiceMarkerSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { id, markerId } = parseMarkerParams(req.params);
        const result = await updateVoiceNoteMarker(
          id,
          markerId,
          req.body,
          req.auth!.userId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/voice-notes/:id/markers/:markerId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { id, markerId } = parseMarkerParams(req.params);
        const result = await deleteVoiceNoteMarker(id, markerId, req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/voice-notes/:id',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseVoiceNoteId(req.params);
        const result = await deleteVoiceNote(id, req.auth!.userId, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  // Prompt 2: Task Linking, Controlled Sharing & Audit
  router.get(
    '/voice-notes/:id/linkable-tasks',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseVoiceNoteId(req.params);
        const parsed = listLinkableTasksQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid linkable tasks query');
        }
        const result = await listLinkableTasksForVoiceNote(
          id,
          parsed.data.search,
          req.auth!.userId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/voice-notes/:id/tasks',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseVoiceNoteId(req.params);
        const result = await getVoiceNoteTaskLinks(id, req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/voice-notes/:id/tasks',
    validateBody(linkVoiceNoteTaskSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseVoiceNoteId(req.params);
        const result = await linkVoiceNoteToTask(id, req.body, req.auth!.userId);
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/voice-notes/:id/tasks/:taskId',
    validateBody(updateVoiceNoteTaskContextSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { id, taskId } = parseVoiceNoteTaskParams(req.params);
        const result = await updateVoiceNoteTaskContext(
          id,
          taskId,
          req.body,
          req.auth!.userId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/voice-notes/:id/tasks/:taskId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { id, taskId } = parseVoiceNoteTaskParams(req.params);
        const result = await unlinkVoiceNoteFromTask(id, taskId, req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/voice-notes/:id/tasks/:taskId/sharing',
    validateBody(updateVoiceNoteTaskSharingSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { id, taskId } = parseVoiceNoteTaskParams(req.params);
        const result = await updateVoiceNoteTaskSharing(
          id,
          taskId,
          req.body,
          req.auth!.userId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/tasks/:taskId/voice-notes',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = taskVoiceNotesParamsSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid task ID');
        }
        const result = await listTaskVoiceNotes(parsed.data.taskId, req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
