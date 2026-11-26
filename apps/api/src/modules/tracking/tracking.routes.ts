import { Router } from 'express';
import { TrackingCodeParamSchema } from '../orders/orders.schema.js';
import { validateParams } from '../../middleware/validate.js';
import { createRateLimiter } from '../../common/rate-limiter.js';
import { config } from '../../common/config.js';
import { pool } from '../../database/pool.js';
import { sendSuccess } from '../../common/envelope.js';
import { AppError } from '../../common/errors.js';
import type { RowDataPacket } from 'mysql2/promise';

const router = Router();

// Public rate limiting for tracking: 30 requests / min / IP (docs/05-api-integration.md line 35)
const trackingRateLimiter = createRateLimiter(config.rateLimit.trackingPerMinute);

router.get(
  '/:trackingCode',
  trackingRateLimiter,
  validateParams(TrackingCodeParamSchema),
  async (req, res, next) => {
    try {
      const trackingCode = req.params.trackingCode;

      // 1. Fetch order by tracking_code
      const [orderRows] = await pool.query<RowDataPacket[]>(
        `SELECT id, status FROM orders WHERE tracking_code = ? LIMIT 1;`,
        [trackingCode]
      );

      if (orderRows.length === 0) {
        throw AppError.notFound('Không tìm thấy thông tin vận đơn với mã tra cứu này.');
      }

      const order = orderRows[0];

      // 2. Fetch public timeline events (NO PII, NO internal_note, NO actor_id per docs/03-domain.md line 47)
      const [eventRows] = await pool.query<RowDataPacket[]>(
        `SELECT event_type, order_status, public_message, created_at
         FROM tracking_events
         WHERE order_id = ?
         ORDER BY created_at ASC, id ASC;`,
        [order.id]
      );

      const publicEvents = eventRows.map(r => ({
        eventType: r.event_type,
        orderStatus: r.order_status,
        publicMessage: r.public_message,
        createdAt: new Date(r.created_at).toISOString(),
      }));

      return sendSuccess(
        res,
        {
          trackingCode,
          status: order.status,
          events: publicEvents,
        },
        200
      );
    } catch (error) {
      return next(error);
    }
  }
);

export const trackingRouter = router;
