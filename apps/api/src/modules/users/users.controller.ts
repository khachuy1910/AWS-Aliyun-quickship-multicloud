import type { Request, Response, NextFunction } from 'express';
import { usersService } from './users.service.js';
import { sendSuccess } from '../../common/envelope.js';
import { AppError } from '../../common/errors.js';

export class UsersController {
  async createUser(req: Request, res: Response, next: NextFunction) {
    try {
      const createdUser = await usersService.createUser(req.body);
      return sendSuccess(res, createdUser, 201);
    } catch (error) {
      return next(error);
    }
  }

  async setUserActive(req: Request<{ userId: string }>,  res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw AppError.unauthenticated();
      }
      const targetUserId = req.params.userId;
      const { isActive } = req.body;
      const updatedUser = await usersService.setUserActive(targetUserId, isActive, req.user.id);
      return sendSuccess(res, updatedUser, 200);
    } catch (error) {
      return next(error);
    }
  }
}

export const usersController = new UsersController();
