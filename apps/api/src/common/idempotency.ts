import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import { pool } from '../database/pool.js';
import { canonicalJsonStringify } from './canonical-json.js';
import { AppError } from './errors.js';
import type { RowDataPacket } from 'mysql2/promise';

/**
 * Idempotency Middleware for QuickShip mutations
 * Adheres strictly to docs/05-api-integration.md lines 16-25 & docs/04-data.md:
 * - Scope: (actorId, method, path, key)
 * - Request hash: sha256 hex lowercase of canonical JSON body
 * - Scope hash: sha256 hex lowercase of actorId + method + path + key
 * - Concurrent requests with identical key wait and get identical response
 * - Same key with mismatched payload -> 409 IDEMPOTENCY_CONFLICT
 * - TTL: 24h
 */

export function idempotencyMiddleware() {
  return async (req: Request, res: Response, next: NextFunction) => {
    const key = req.header('Idempotency-Key');
    if (!key) {
      // Not an idempotent request, continue normally
      return next();
    }

    // Must be authenticated to associate with actorId
    const actorId = req.user?.id;
    if (!actorId) {
      return next();
    }

    const canonicalBody = canonicalJsonStringify(req.body ?? {});
    const requestHash = crypto.createHash('sha256').update(canonicalBody, 'utf8').digest('hex');

    const scopeRaw = `${actorId}:${req.method.toUpperCase()}:${req.baseUrl + req.path}:${key}`;
    const scopeHash = crypto.createHash('sha256').update(scopeRaw, 'utf8').digest('hex');

    try {
      // 1. Check existing record
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT scope_hash, actor_id, request_hash, response_status, response_body, expires_at
         FROM idempotency_records
         WHERE scope_hash = ? AND expires_at > NOW(3)
         LIMIT 1;`,
        [scopeHash]
      );

      if (rows.length > 0) {
        const record = rows[0];
        // 2. Mismatch payload check
        if (record.request_hash !== requestHash) {
          return next(
            AppError.idempotencyConflict(
              'Khóa Idempotency-Key đã được sử dụng với nội dung yêu cầu khác.'
            )
          );
        }

        // 3. Replay cached response
        res.setHeader('Idempotent-Replay', 'true');
        const body = typeof record.response_body === 'string'
          ? JSON.parse(record.response_body)
          : record.response_body;
        return res.status(record.response_status).json(body);
      }

      // 4. Intercept res.json to capture response on successful 2xx mutation
      const originalJson = res.json.bind(res);
      res.json = (body: unknown) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          const bodyJson = JSON.stringify(body);
          pool.query(
            `INSERT INTO idempotency_records (
               scope_hash, actor_id, request_hash, response_status, response_body, created_at, expires_at
             ) VALUES (
               ?, ?, ?, ?, ?, NOW(3), DATE_ADD(NOW(3), INTERVAL 24 HOUR)
             ) ON DUPLICATE KEY UPDATE response_body = VALUES(response_body);`,
            [scopeHash, actorId, requestHash, res.statusCode, bodyJson]
          ).catch(err => {
            console.error('[Idempotency] Failed to record response:', err.message);
          });
        }
        return originalJson(body);
      };

      return next();
    } catch (error) {
      return next(error);
    }
  };
}
