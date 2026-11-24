import type { Request, Response, NextFunction } from 'express';
import { AppError } from './errors.js';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

/**
 * In-memory sliding window rate limiter
 * Follows docs/05-api-integration.md line 35:
 * - Login: 10 requests / min / IP
 * - Tracking: 30 requests / min / IP
 */
export function createRateLimiter(limit: number, windowMs = 60_000) {
  const buckets = new Map<string, RateLimitBucket>();

  // Cleanup expired entries periodically (every 5 mins)
  setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, 300_000).unref();

  return (req: Request, _res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const bucket = buckets.get(ip);

    if (!bucket || bucket.resetAt <= now) {
      buckets.set(ip, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (bucket.count >= limit) {
      return next(AppError.rateLimited());
    }

    bucket.count++;
    return next();
  };
}
