import { Router } from 'express';
import { usersController } from './users.controller.js';
import { CreateUserRequestSchema, SetUserActiveRequestSchema, UserIdParamSchema } from './users.schema.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

const router = Router();

// All user management routes require ADMIN role per contracts/openapi.json
router.use(requireAuth, requireRole('ADMIN'));

router.post(
  '/',
  validateBody(CreateUserRequestSchema),
  (req, res, next) => usersController.createUser(req, res, next)
);

router.patch<{ userId: string }>(
  '/:userId/active',
  validateParams(UserIdParamSchema),
  validateBody(SetUserActiveRequestSchema),
  (req, res, next) => usersController.setUserActive(req, res, next)
);

export const usersRouter = router;
