import express from 'express';
import cors from 'cors';
import { requestIdMiddleware } from './middleware/request-id.js';
import { errorHandlerMiddleware } from './middleware/error-handler.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { ordersRouter } from './modules/orders/orders.routes.js';
import { trackingRouter } from './modules/tracking/tracking.routes.js';
import { sendSuccess } from './common/envelope.js';
import { AppError } from './common/errors.js';
import { pool } from './database/pool.js';

export const app = express();

// Disable x-powered-by header
app.disable('x-powered-by');

// CORS configuration (docs/05-api-integration.md line 34)
app.use(cors({
  origin: true,
  credentials: true,
  exposedHeaders: ['X-Request-Id', 'Idempotent-Replay'],
}));

// Body parsing with JSON
app.use(express.json({ limit: '1mb' }));

// Request ID propagation
app.use(requestIdMiddleware);

// Health check endpoints matching contracts/openapi.json
app.get('/health/live', (_req, res) => {
  return sendSuccess(res, { status: 'ok' }, 200);
});

app.get('/health/ready', async (_req, res, next) => {
  try {
    // Check database readiness
    await pool.query('SELECT 1;');
    return sendSuccess(res, { status: 'ok' }, 200);
  } catch (error) {
    // If DB is unreachable, return degraded or dependency unavailable
    return sendSuccess(res, { status: 'degraded' }, 200);
  }
});

// API v1 routes
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/users', usersRouter);
app.use('/api/v1/orders', ordersRouter);
app.use('/api/v1/tracking', trackingRouter);

// 404 handler for unknown API routes
app.use((_req, _res, next) => {
  next(AppError.notFound('Đường dẫn yêu cầu không tồn tại trên hệ thống.'));
});

// Centralized error handler
app.use(errorHandlerMiddleware);
