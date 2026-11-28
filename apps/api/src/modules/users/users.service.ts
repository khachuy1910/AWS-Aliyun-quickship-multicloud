import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { pool } from '../../database/pool.js';
import { AppError } from '../../common/errors.js';
import type { CreateUserRequest } from './users.schema.js';
import type { AuthUser } from '../../middleware/auth.js';
import type { RowDataPacket } from 'mysql2/promise';

export class UsersService {
  async createUser(input: CreateUserRequest): Promise<AuthUser> {
    const emailNormalized = input.email.toLowerCase().trim();

    // Check email uniqueness
    const [existing] = await pool.query<RowDataPacket[]>(
      `SELECT id FROM users WHERE email = ? LIMIT 1;`,
      [emailNormalized]
    );

    if (existing.length > 0) {
      throw AppError.stateConflict('Email này đã được sử dụng trên hệ thống.');
    }

    // Hash password with bcrypt cost 12 per docs/03-domain.md line 49
    const passwordHash = await bcrypt.hash(input.password, 12);
    const userId = crypto.randomUUID();
    const now = new Date();

    try {
      await pool.query(
        `INSERT INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, TRUE, ?, ?);`,
        [userId, emailNormalized, passwordHash, input.displayName.trim(), input.role, now, now]
      );
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ER_DUP_ENTRY') {
        throw AppError.stateConflict('Email này đã được sử dụng trên hệ thống.');
      }
      throw error;
    }

    return {
      id: userId,
      email: emailNormalized,
      displayName: input.displayName.trim(),
      role: input.role,
      isActive: true,
    };
  }

  async setUserActive(targetUserId: string, isActive: boolean, currentAdminId: string): Promise<AuthUser> {
    // Check self-disable rule per docs/03-domain.md line 62
    if (targetUserId === currentAdminId && !isActive) {
      throw AppError.stateConflict('Không thể tự vô hiệu hóa tài khoản quản trị của chính mình.');
    }

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, email, display_name, role, is_active FROM users WHERE id = ? LIMIT 1;`,
      [targetUserId]
    );

    if (rows.length === 0) {
      throw AppError.notFound('Không tìm thấy người dùng được chỉ định.');
    }

    const targetUser = rows[0];

    // Check last active admin rule per docs/03-domain.md line 62
    if (targetUser.role === 'ADMIN' && !isActive) {
      const [adminCountRows] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(*) as activeCount FROM users WHERE role = 'ADMIN' AND is_active = TRUE;`
      );
      const activeAdminCount = Number(adminCountRows[0].activeCount);
      if (activeAdminCount <= 1) {
        throw AppError.stateConflict('Không thể vô hiệu hóa quản trị viên đang hoạt động cuối cùng của hệ thống.');
      }
    }

    const now = new Date();
    await pool.query(
      `UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?;`,
      [isActive, now, targetUserId]
    );

    return {
      id: targetUser.id,
      email: targetUser.email,
      displayName: targetUser.display_name,
      role: targetUser.role,
      isActive,
    };
  }
}

export const usersService = new UsersService();
