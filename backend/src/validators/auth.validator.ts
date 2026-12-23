import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email'),
  password: z.string().min(1, 'Password is required'),
});

export const changePasswordSchema = z.object({
  password: z.string().min(1, 'Enter your current password'),
  newPassword: z
    .string()
    .min(15, 'Use at least 15 characters for your new password')
    .refine((s) => Buffer.byteLength(s) <= 72, 'Password must be at most 72 bytes'),
});

export const registerSchema = z.object({
  name: z.string().min(1, 'Name is required').max(120),
  email: z.string().trim().toLowerCase().email('Invalid email').max(180),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .refine((s) => Buffer.byteLength(s) <= 72, 'Password must be at most 72 bytes'),
  role: z.enum(['MANAGER', 'SALES', 'ACCOUNTANT', 'PHOTOGRAPHER', 'VIDEOGRAPHER', 'EDITOR']),
  phone: z.string().max(20).optional(),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
