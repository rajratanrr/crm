import { z } from 'zod';

export const loginSchema = z.object({
  code: z.string().trim().max(32).optional(),
  email: z.string().trim().toLowerCase().email('Invalid email'),
  password: z.string().min(1, 'Password is required'),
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
