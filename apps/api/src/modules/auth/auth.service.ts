import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { pool } from '../../database/pool.js';
import { config } from '../../common/config.js';
import { AppError } from '../../common/errors.js';
import type { LoginRequest } from './auth.schema.js';
import type { AuthUser, JwtPayload } from '../../middleware/auth.js';
import type { RowDataPacket } from 'mysql2/promise';

export class AuthService {
  async login(input: LoginRequest): Promise<{ accessToken: string; expiresIn: number; user: AuthUser }> {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, email, password_hash, display_name, role, is_active FROM users WHERE email = ? LIMIT 1;`,
      [input.email.toLowerCase().trim()]
    );

    if (rows.length === 0) {
      throw AppError.unauthenticated('Email hoặc mật khẩu không chính xác.');
    }

    const row = rows[0];

    // Check account active status
    if (!row.is_active) {
      throw AppError.accountDisabled('Tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên.');
    }

    // Verify password with bcrypt
    const passwordMatch = await bcrypt.compare(input.password, row.password_hash);
    if (!passwordMatch) {
      throw AppError.unauthenticated('Email hoặc mật khẩu không chính xác.');
    }

    const user: AuthUser = {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
      isActive: Boolean(row.is_active),
    };

    return issueSession(user);
  }
}

export function issueSession(user: AuthUser): { accessToken: string; expiresIn: number; user: AuthUser } {
  const tokenPayload: JwtPayload = {
    sub: user.id,
    role: user.role,
  };

  const accessToken = jwt.sign(tokenPayload, config.jwt.secret, {
    algorithm: 'HS256',
    expiresIn: config.jwt.expiresInSeconds,
  });

  return {
    accessToken,
    expiresIn: config.jwt.expiresInSeconds,
    user,
  };
}

export const authService = new AuthService();
