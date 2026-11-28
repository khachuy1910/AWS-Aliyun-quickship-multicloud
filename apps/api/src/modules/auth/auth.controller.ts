import type { Request, Response, NextFunction } from 'express';
import { authService } from './auth.service.js';
import { sendSuccess } from '../../common/envelope.js';
import { AppError } from '../../common/errors.js';

export class AuthController {
  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const session = await authService.login(req.body);
      return sendSuccess(res, session, 200);
    } catch (error) {
      return next(error);
    }
  }

  async me(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw AppError.unauthenticated();
      }
      return sendSuccess(res, req.user, 200);
    } catch (error) {
      return next(error);
    }
  }
}

export const authController = new AuthController();
