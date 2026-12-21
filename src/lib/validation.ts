import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(256),
});

export const setupPasswordSchema = z.object({
  token: z.string().trim().min(20).max(256),
  password: z.string().min(10, 'Password must be at least 10 characters').max(256),
});

export const resetPasswordSchema = setupPasswordSchema;

export const updateGymSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().max(32).nullable().optional(),
  email: z.string().trim().email().max(254).nullable().optional(),
  address: z.string().trim().max(400).nullable().optional(),
  expiringWindowDays: z.number().int().min(1).max(30).optional(),
});
