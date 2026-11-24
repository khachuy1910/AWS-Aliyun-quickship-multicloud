import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../common/config.js';
import { AppError } from '../common/errors.js';
import { pool } from '../database/pool.js';
import type { RowDataPacket } from 'mysql2/promise';

export type UserRole = 'SENDER' | 'DRIVER' | 'DISPATCHER' | 'ADMIN';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
}

export interface JwtPayload {
  sub: string;
  role: UserRole;
  iat?: number;
  exp?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/**
 * Authentication Middleware:
 * - Checks Authorization: Bearer <token>
 * - Verifies JWT HS256 signature and expiration
 * - Re-validates user existence and is_active flag in database on each request (docs/03-domain.md)
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const authHeader = req.header('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(AppError.unauthenticated('Vui lòng cung cấp token xác thực hợp lệ.'));
  }

  const token = authHeader.slice(7).trim();
  let decoded: JwtPayload;
  try {
    decoded = jwt.verify(token, config.jwt.secret, { algorithms: ['HS256'] }) as JwtPayload;
  } catch (_err) {
    return next(AppError.unauthenticated('Token không hợp lệ hoặc đã hết hạn.'));
  }

  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, email, display_name, role, is_active FROM users WHERE id = ? LIMIT 1;`,
      [decoded.sub]
    );

    if (rows.length === 0) {
      return next(AppError.unauthenticated('Người dùng không còn tồn tại trong hệ thống.'));
    }

    const row = rows[0];
    if (!row.is_active) {
      // 403 ACCOUNT_DISABLED according to docs/03-domain.md line 63
      return next(AppError.accountDisabled());
    }

    req.user = {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      role: row.role as UserRole,
      isActive: Boolean(row.is_active),
    };

    return next();
  } catch (error) {
    return next(error);
  }
}

/**
 * Role-Based Access Control Guard
 */
export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(AppError.unauthenticated());
    }

    if (!allowedRoles.includes(req.user.role)) {
      // Return 403 FORBIDDEN for wrong role per docs/05-api-integration.md line 13
      return next(AppError.forbidden());
    }

    return next();
  };
}

/**
 * Ownership Helper:
 * If a user does not own an order, return 404 NOT_FOUND instead of 403
 * to prevent leaking existence of private records (docs/05-api-integration.md line 13).
 */
export function checkOrderOwnership(orderSenderId: string, currentUserId: string, role: UserRole) {
  if (role === 'ADMIN' || role === 'DISPATCHER') {
    return true;
  }
  if (role === 'SENDER' && orderSenderId === currentUserId) {
    return true;
  }
  return false;
}
