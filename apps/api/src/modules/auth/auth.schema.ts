import { z } from 'zod/v3';

export const LoginRequestSchema = z.object({
  email: z.string().email('Email không đúng định dạng'),
  password: z.string().min(1, 'Mật khẩu không được để trống').max(128, 'Mật khẩu tối đa 128 ký tự'),
}).strict();

export type LoginRequest = z.infer<typeof LoginRequestSchema>;
