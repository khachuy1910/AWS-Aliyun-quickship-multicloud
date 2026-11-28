/**
 * QS-08 (P4) — Route HTTP cho phân công và giao hàng, mount tại /api/v1/orders.
 *
 *   POST /:orderId/assign | reassign | retry-delivery | return     DISPATCHER, ADMIN
 *   POST /:orderId/pickup | start-delivery | deliver | fail-delivery  DRIVER được giao
 *
 * Thứ tự xử lý: JWT + user active (401/403 ACCOUNT_DISABLED) → role của endpoint (403) → path/body
 * (400) → Idempotency-Key (400) → transaction: idempotency + applyDeliveryAction (404/409) → commit.
 * Response thành công: 200 `{ data: Order }`; replay trả cùng body kèm header `Idempotent-Replay: true`.
 */
import { Router } from "express";
import type { z } from "zod";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { applyDeliveryAction, type DeliveryActionInput } from "./delivery.service.js";
import { parseOrBadRequest, sendIdempotentMutation, toAppError } from "./http.js";
import { ACTION_BODY_SCHEMAS, OrderIdParamsSchema } from "./schemas.js";
import { DELIVERY_ACTIONS, TRANSITION_RULES } from "./state-machine.js";

const router = Router();

for (const action of DELIVERY_ACTIONS) {
  router.post(
    `/:orderId/${action}`,
    requireAuth,
    requireRole(...TRANSITION_RULES[action].roles),
    async (req, res, next) => {
      try {
        const { orderId } = parseOrBadRequest(OrderIdParamsSchema, req.params, "orderId");
        const body = parseOrBadRequest(ACTION_BODY_SCHEMAS[action] as z.ZodType<unknown>, req.body);
        const input = { action, body } as DeliveryActionInput;
        await sendIdempotentMutation(req, res, body, 200, (conn, actor) =>
          applyDeliveryAction(conn, actor, orderId, input),
          { event: `delivery.${action}`, ids: { orderId } }
        );
      } catch (err) {
        next(toAppError(err, req.requestId));
      }
    }
  );
}

export const deliveryRouter = router;
