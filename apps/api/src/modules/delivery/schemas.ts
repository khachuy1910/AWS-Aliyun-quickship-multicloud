/**
 * QS-08 (P4) — Zod schema cho input của các endpoint phân công/giao hàng.
 *
 * Chép đúng components.schemas trong contracts/openapi.json (AssignRequest, DeliverRequest,
 * ReasonRequest) và tham số path orderId. Field lạ bị từ chối (additionalProperties: false).
 * Header Idempotency-Key do idempotency helper của P3 validate, không lặp lại ở đây.
 * Chuyển lỗi Zod thành 400 VALIDATION_ERROR là việc của error handler chung (P3).
 */
import { z } from "zod";
import type { DeliveryAction } from "./state-machine.js";

export const OrderIdParamsSchema = z.strictObject({
  orderId: z.uuid()
});

/** AssignRequest — dùng cho assign và reassign. */
export const AssignRequestSchema = z.strictObject({
  driverId: z.uuid()
});

/** DeliverRequest — chỉ nhận proofId do server cấp, không nhận URL từ client. */
export const DeliverRequestSchema = z.strictObject({
  proofId: z.uuid()
});

/** ReasonRequest — fail-delivery, retry-delivery, return (minLength 1, maxLength 500). */
export const ReasonRequestSchema = z.strictObject({
  reason: z.string().min(1).max(500)
});

/**
 * pickup và start-delivery không có requestBody trong OpenAPI.
 * Chấp nhận body vắng mặt hoặc `{}`; mọi field khác bị từ chối.
 */
export const NoBodySchema = z.strictObject({}).optional();

export type AssignRequest = z.infer<typeof AssignRequestSchema>;
export type DeliverRequest = z.infer<typeof DeliverRequestSchema>;
export type ReasonRequest = z.infer<typeof ReasonRequestSchema>;

export const ACTION_BODY_SCHEMAS = {
  assign: AssignRequestSchema,
  reassign: AssignRequestSchema,
  pickup: NoBodySchema,
  "start-delivery": NoBodySchema,
  deliver: DeliverRequestSchema,
  "fail-delivery": ReasonRequestSchema,
  "retry-delivery": ReasonRequestSchema,
  return: ReasonRequestSchema
} as const satisfies Record<DeliveryAction, z.ZodType>;
