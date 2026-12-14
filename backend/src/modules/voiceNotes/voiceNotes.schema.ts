import { VoiceNoteUploadStatus } from '@prisma/client';
import { z } from 'zod';

export const voiceNoteIdParamSchema = z.object({
  id: z.string().uuid('Invalid voice note ID'),
});

export const voiceMarkerParamsSchema = z.object({
  id: z.string().uuid('Invalid voice note ID'),
  markerId: z.string().uuid('Invalid marker ID'),
});

export const initialMarkerInputSchema = z.object({
  positionMs: z.coerce.number().int().min(0).max(86_400_000),
  label: z.string().trim().min(1, 'Marker label is required').max(160),
});

export const createVoiceNoteSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(160),
  mimeType: z.string().trim().min(3).max(80).default('audio/mp4'),
  originalFilename: z.string().trim().min(1).max(255).optional(),
  durationMs: z.coerce.number().int().min(0).max(86_400_000).default(0),
  recordingStartedAt: z.string().datetime({ offset: true }),
  recordingEndedAt: z.string().datetime({ offset: true }).optional(),
  clientRequestId: z.string().trim().min(8).max(64).optional(),
  markers: z.array(initialMarkerInputSchema).max(100).optional(),
});

export const completeVoiceUploadSchema = z.object({
  durationMs: z.coerce.number().int().min(1, 'Duration must be positive').max(86_400_000).optional(),
  recordingEndedAt: z.string().datetime({ offset: true }).optional(),
  title: z.string().trim().min(1).max(160).optional(),
  markers: z.array(initialMarkerInputSchema).max(100).optional(),
});

export const updateVoiceNoteSchema = z.object({
  title: z.string().trim().min(1, 'Title cannot be empty').max(160),
});

export const createVoiceMarkerSchema = z.object({
  positionMs: z.coerce.number().int().min(0).max(86_400_000),
  label: z.string().trim().min(1, 'Marker label is required').max(160),
});

export const updateVoiceMarkerSchema = z.object({
  label: z.string().trim().min(1, 'Marker label cannot be empty').max(160).optional(),
  positionMs: z.coerce.number().int().min(0).max(86_400_000).optional(),
});

export const listVoiceNotesQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  fromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid fromDate (YYYY-MM-DD)')
    .optional(),
  toDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid toDate (YYYY-MM-DD)')
    .optional(),
  uploadStatus: z
    .enum([
      VoiceNoteUploadStatus.PENDING_UPLOAD,
      VoiceNoteUploadStatus.UPLOADING,
      VoiceNoteUploadStatus.UPLOADED,
      VoiceNoteUploadStatus.FAILED,
      'ALL',
    ])
    .optional(),
  linkFilter: z
    .enum(['ALL', 'LINKED', 'UNLINKED', 'PRIVATE', 'SHARED'])
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const voiceNoteTaskParamsSchema = z.object({
  id: z.string().uuid('Invalid voice note ID'),
  taskId: z.string().uuid('Invalid task ID'),
});

export const taskVoiceNotesParamsSchema = z.object({
  taskId: z.string().uuid('Invalid task ID'),
});

export const listLinkableTasksQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
});

export const linkVoiceNoteTaskSchema = z.object({
  taskId: z.string().uuid('Invalid task ID'),
  contextNote: z
    .string()
    .trim()
    .max(300, 'Context note cannot exceed 300 characters')
    .optional(),
});

export const updateVoiceNoteTaskContextSchema = z.object({
  contextNote: z
    .string()
    .trim()
    .max(300, 'Context note cannot exceed 300 characters')
    .nullable(),
});

export const updateVoiceNoteTaskSharingSchema = z.object({
  sharingStatus: z.enum(['PRIVATE', 'SHARED']),
});

export type CreateVoiceNoteInput = z.infer<typeof createVoiceNoteSchema>;
export type CompleteVoiceUploadInput = z.infer<typeof completeVoiceUploadSchema>;
export type UpdateVoiceNoteInput = z.infer<typeof updateVoiceNoteSchema>;
export type CreateVoiceMarkerInput = z.infer<typeof createVoiceMarkerSchema>;
export type UpdateVoiceMarkerInput = z.infer<typeof updateVoiceMarkerSchema>;
export type ListVoiceNotesQuery = z.infer<typeof listVoiceNotesQuerySchema>;
export type LinkVoiceNoteTaskInput = z.infer<typeof linkVoiceNoteTaskSchema>;
export type UpdateVoiceNoteTaskContextInput = z.infer<
  typeof updateVoiceNoteTaskContextSchema
>;
export type UpdateVoiceNoteTaskSharingInput = z.infer<
  typeof updateVoiceNoteTaskSharingSchema
>;
