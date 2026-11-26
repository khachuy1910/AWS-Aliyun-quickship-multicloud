import type { Response } from 'express';
import type { ErrorCode } from './errors.js';

export interface SuccessEnvelope<T> {
  data: T;
}

export interface ListEnvelope<T> {
  data: T[];
  meta: {
    page: number;
    pageSize: number;
    total: number;
  };
}

export interface ErrorEnvelope {
  error: {
    code: ErrorCode | string;
    message: string;
    details?: Record<string, unknown>;
    requestId: string;
  };
}

export function sendSuccess<T>(res: Response, data: T, status = 200): Response {
  const envelope: SuccessEnvelope<T> = { data };
  return res.status(status).json(envelope);
}

export function sendList<T>(
  res: Response,
  items: T[],
  meta: { page: number; pageSize: number; total: number },
  status = 200
): Response {
  const envelope: ListEnvelope<T> = { data: items, meta };
  return res.status(status).json(envelope);
}

export function sendError(
  res: Response,
  code: ErrorCode | string,
  message: string,
  requestId: string,
  status = 500,
  details?: Record<string, unknown>
): Response {
  const envelope: ErrorEnvelope = {
    error: {
      code,
      message,
      requestId,
      ...(details && Object.keys(details).length > 0 ? { details } : {}),
    },
  };
  return res.status(status).json(envelope);
}
