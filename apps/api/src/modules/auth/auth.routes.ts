import { Router } from 'express';
import { authController } from './auth.controller.js';
import { LoginRequestSchema } from './auth.schema.js';
import { validateBody } from '../../middleware/validate.js';
import { requireAuth } from '../../middleware/auth.js';
import { createRateLimiter } from '../../common/rate-limiter.js';
import { config } from '../../common/config.js';

const router = Router();

// Rate limited login: 10 requests / min / IP per docs/05-api-integration.md line 35
const loginRateLimiter = createRateLimiter(config.rateLimit.loginPerMinute);

router.post(
  '/login',
  loginRateLimiter,
  validateBody(LoginRequestSchema),
  (req, res, next) => authController.login(req, res, next)
);

router.get(
  '/me',
  requireAuth,
  (req, res, next) => authController.me(req, res, next)
);

export const authRouter = router;
