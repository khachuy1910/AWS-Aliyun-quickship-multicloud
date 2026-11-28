import { CompleteRegistration, RegistrationEmail, requestRegistration, verifiedEmail } from './registration.js';
import { usersService } from '../users/users.service.js';
import { issueSession } from './auth.service.js';
import { sendSuccess } from '../../common/envelope.js';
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

router.post('/register/email', createRateLimiter(3), validateBody(RegistrationEmail), async (req, res) => {
  sendSuccess(res, await requestRegistration(req.body.email), 200);
});

router.post('/register', createRateLimiter(10), validateBody(CompleteRegistration), async (req, res) => {
  const { challenge, code, displayName, password } = req.body;
  const email = verifiedEmail(challenge, code);
  const sender = await usersService.createUser({ email, displayName, password, role: 'SENDER' });
  sendSuccess(res, issueSession(sender), 201);
});

router.get(
  '/me',
  requireAuth,
  (req, res, next) => authController.me(req, res, next)
);

export const authRouter = router;
