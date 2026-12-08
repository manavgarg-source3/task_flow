import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email address is required').max(255),
  password: z.string().min(1, 'Password is required').max(128),
  deviceId: z.string().trim().min(1).max(128).optional(),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required').max(512),
});

export const logoutSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required').max(512),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(128),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

export const sessionIdParamSchema = z.object({
  sessionId: z.string().uuid('Invalid session ID'),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type LogoutInput = z.infer<typeof logoutSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
