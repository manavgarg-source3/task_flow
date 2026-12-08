import { BuzzerStatus } from '@prisma/client';
import { z } from 'zod';

export const createBuzzerCallSchema = z.object({
  recipientId: z.string().uuid('Valid recipientId is required'),
  message: z
    .string()
    .trim()
    .max(240, 'Message must be 240 characters or less')
    .optional(),
  pace: z.enum(['SLOW', 'NORMAL', 'FAST']).default('NORMAL'),
  clientRequestId: z.string().trim().min(1).max(64).optional(),
});

export const buzzerIdParamSchema = z.object({
  id: z.string().uuid('Invalid buzzer call ID'),
});

export const listBuzzerCallsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  status: z.nativeEnum(BuzzerStatus).optional(),
});

export type CreateBuzzerCallInput = z.infer<typeof createBuzzerCallSchema>;
export type ListBuzzerCallsQuery = z.infer<typeof listBuzzerCallsQuerySchema>;
