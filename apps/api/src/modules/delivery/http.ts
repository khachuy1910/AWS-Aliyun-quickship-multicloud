/**
 * QS-08 (P4) — Cầu nối giữa module delivery/assignments và lớp HTTP chung của P3.
 *
 * Error handler chung chỉ nhận `AppError` và ZodError của `zod/v3`, còn schema P4 dùng `zod` v4 và
 * service ném `DeliveryError`. Thay vì sửa error handler, module chuyển mọi lỗi sang `AppError`
 * trước khi gọi `next(err)`, nên envelope `{ error: { code, message, details, requestId } }` giữ nguyên.
 */
import type { Request, Response } from "express";
import type { PoolConnection } from "mysql2/promise";
import type { z } from "zod";
import { AppError } from "../../common/errors.js";
import {
  readIdempotencyKey,
  runIdempotentTransaction,
  type IdempotentOptions
} from "../../common/idempotent-transaction.js";
import { pool } from "../../database/pool.js";
import { logBusinessEvent, summarizeError, summarizeResult, type BusinessIds } from "./business-log.js";
import { DeliveryError } from "./delivery-error.js";
import type { Actor } from "./delivery.service.js";

/** Validate bằng Zod v4; lỗi → 400 VALIDATION_ERROR, details theo cùng dạng error handler của P3. */
export function parseOrBadRequest<T>(schema: z.ZodType<T>, value: unknown, fallbackPath = "body"): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const details: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    const path = issue.path.map(String).join(".") || fallbackPath;
    (details[path] ??= []).push(issue.message);
  }
  throw AppError.badRequest("Dữ liệu yêu cầu không hợp lệ.", details);
}

/** DeliveryError → AppError cùng code/status. Lỗi 500 không trả `details` ra client, chỉ ghi log. */
export function toAppError(err: unknown, requestId?: string): unknown {
  if (!(err instanceof DeliveryError)) return err;
  if (err.httpStatus === 500) {
    console.error(
      JSON.stringify({ level: "error", service: "api", module: "delivery", requestId, code: err.code, details: err.details })
    );
    return AppError.internal();
  }
  return new AppError(err.code, err.message, err.httpStatus, err.details ? { ...err.details } : undefined);
}

export interface MutationLogMeta {
  /** Tên thao tác trong log nghiệp vụ, ví dụ `delivery.assign`, `handover.confirm`. */
  readonly event: string;
  /** ID biết trước khi chạy (từ path/body), để log được cả khi thao tác bị từ chối. */
  readonly ids?: BusinessIds;
}

/**
 * Chạy một mutation POST trong transaction có idempotency rồi gửi response.
 * Header Idempotency-Key bắt buộc; replay gắn `Idempotent-Replay: true`.
 * Ghi một dòng log nghiệp vụ (business-log.ts) SAU khi commit hoặc khi thất bại; không ghi body.
 */
export async function sendIdempotentMutation<T>(
  req: Request,
  res: Response,
  body: unknown,
  successStatus: number,
  mutate: (conn: PoolConnection, actor: Actor) => Promise<T>,
  meta: MutationLogMeta,
  options: IdempotentOptions = {}
): Promise<void> {
  if (!req.user) throw AppError.unauthenticated();
  const actor: Actor = { id: req.user.id, role: req.user.role };
  const start = Date.now();
  const base = { event: meta.event, requestId: req.requestId, actorId: actor.id, actorRole: actor.role, ...meta.ids };
  try {
    const key = readIdempotencyKey(req);
    const result = await runIdempotentTransaction<{ data: T }>(
      pool,
      { actorId: actor.id, method: req.method, path: req.baseUrl + req.path, key, body },
      successStatus,
      async (conn) => ({ data: await mutate(conn, actor) }),
      options
    );
    logBusinessEvent({
      ...base,
      ...summarizeResult(result.body.data),
      outcome: result.replayed ? "replay" : "ok",
      httpStatus: result.status,
      durationMs: Date.now() - start
    });
    if (result.replayed) res.setHeader("Idempotent-Replay", "true");
    res.status(result.status).json(result.body);
  } catch (err) {
    logBusinessEvent({ ...base, ...summarizeError(err), durationMs: Date.now() - start });
    throw err;
  }
}
