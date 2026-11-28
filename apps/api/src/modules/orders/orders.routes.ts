import { Router } from 'express';
import { ordersController } from './orders.controller.js';
import {
  QuoteRequestSchema,
  CreateOrderRequestSchema,
  OrderIdParamSchema,
} from './orders.schema.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { idempotencyMiddleware } from '../../common/idempotency.js';

const router = Router();

// 1. Quote endpoint (SENDER)
router.post(
  '/quote',
  requireAuth,
  requireRole('SENDER'),
  validateBody(QuoteRequestSchema),
  (req, res, next) => ordersController.quote(req, res, next)
);

// 2. Create order (SENDER with Idempotency)
router.post(
  '/',
  requireAuth,
  requireRole('SENDER'),
  idempotencyMiddleware(),
  validateBody(CreateOrderRequestSchema),
  (req, res, next) => ordersController.createOrder(req, res, next)
);

// 3. List orders (SENDER, DRIVER, DISPATCHER, ADMIN)
router.get(
  '/',
  requireAuth,
  requireRole('SENDER', 'DRIVER', 'DISPATCHER', 'ADMIN'),
  (req, res, next) => ordersController.listOrders(req, res, next)
);

// 4. Get order detail
router.get<{ orderId: string }>(
  '/:orderId',
  requireAuth,
  requireRole('SENDER', 'DRIVER', 'DISPATCHER', 'ADMIN'),
  validateParams(OrderIdParamSchema),
  (req, res, next) => ordersController.getOrder(req, res, next)
);

// 5. Get internal order timeline
router.get<{ orderId: string }>(
  '/:orderId/timeline',
  requireAuth,
  requireRole('SENDER', 'DRIVER', 'DISPATCHER', 'ADMIN'),
  validateParams(OrderIdParamSchema),
  (req, res, next) => ordersController.getOrderTimeline(req, res, next)
);

// 6. Cancel order (SENDER, DISPATCHER, ADMIN)
router.post<{ orderId: string }>(
  '/:orderId/cancel',
  requireAuth,
  requireRole('SENDER', 'DISPATCHER', 'ADMIN'),
  validateParams(OrderIdParamSchema),
  (req, res, next) => ordersController.cancelOrder(req, res, next)
);

// 7. Document Job status & Retry
router.get<{ orderId: string }>(
  '/:orderId/document',
  requireAuth,
  requireRole('SENDER', 'DRIVER', 'DISPATCHER', 'ADMIN'),
  validateParams(OrderIdParamSchema),
  (req, res, next) => ordersController.getDocumentJob(req, res, next)
);

router.post<{ orderId: string }>(
  '/:orderId/document/retry',
  requireAuth,
  requireRole('SENDER', 'DISPATCHER', 'ADMIN'),
  validateParams(OrderIdParamSchema),
  (req, res, next) => ordersController.retryDocument(req, res, next)
);

router.get<{ orderId: string }>('/:orderId/document/download', requireAuth,
  requireRole('SENDER', 'DRIVER', 'DISPATCHER', 'ADMIN'), validateParams(OrderIdParamSchema),
  (req, res, next) => ordersController.downloadDocument(req, res, next)
);

export const ordersRouter = router;
