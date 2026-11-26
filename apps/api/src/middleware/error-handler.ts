import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod/v3';
import { AppError, ErrorCodes } from '../common/errors.js';
import { sendError } from '../common/envelope.js';

export function errorHandlerMiddleware(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction
) {
  const requestId = req.requestId || 'req-unknown';

  // 1. Zod Validation Error -> 400 VALIDATION_ERROR
  if (err instanceof ZodError) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of err.issues) {
      const path = issue.path.join('.') || 'body';
      if (!fieldErrors[path]) {
        fieldErrors[path] = [];
      }
      fieldErrors[path].push(issue.message);
    }
    return sendError(
      res,
      ErrorCodes.VALIDATION_ERROR,
      'Dữ liệu yêu cầu không hợp lệ.',
      requestId,
      400,
      fieldErrors
    );
  }

  // 2. Custom AppError
  if (err instanceof AppError) {
    return sendError(
      res,
      err.code,
      err.message,
      requestId,
      err.status,
      err.details
    );
  }

  // 3. Fallback unhandled server error -> 500 INTERNAL_ERROR (Never leak SQL / stack)
  console.error(`[Unhandled Error] [${requestId}]`, err.message);
  return sendError(
    res,
    ErrorCodes.INTERNAL_ERROR,
    'Đã xảy ra lỗi hệ thống nội bộ. Vui lòng thử lại sau.',
    requestId,
    500
  );
}
