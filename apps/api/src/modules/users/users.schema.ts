import { z } from 'zod/v3';

export const CreateUserRequestSchema = z.object({
  email: z.string().email('Email không đúng định dạng'),
  password: z.string().min(12, 'Mật khẩu phải từ 12 ký tự trở lên').max(72, 'Mật khẩu tối đa 72 ký tự'),
  displayName: z.string().min(1, 'Tên hiển thị không được để trống').max(100, 'Tên hiển thị tối đa 100 ký tự'),
  role: z.enum(['SENDER', 'DRIVER', 'DISPATCHER', 'ADMIN'], {
    errorMap: () => ({ message: 'Vai trò phải là SENDER, DRIVER, DISPATCHER hoặc ADMIN' }),
  }),
}).strict();

export const SetUserActiveRequestSchema = z.object({
  isActive: z.boolean(),
}).strict();

export const UserIdParamSchema = z.object({
  userId: z.string().uuid('ID người dùng phải là UUID hợp lệ'),
}).strict();

export type CreateUserRequest = z.infer<typeof CreateUserRequestSchema>;
export type SetUserActiveRequest = z.infer<typeof SetUserActiveRequestSchema>;
