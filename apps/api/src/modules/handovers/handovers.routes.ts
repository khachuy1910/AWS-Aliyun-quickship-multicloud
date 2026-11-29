/**
 * QS-11 (P4) — Route bàn giao, mount tại /api/v1:
 *   POST /handovers                    DISPATCHER, ADMIN   201 { data: { handover, confirmationCode } }
 *   GET  /handovers                    DRIVER (của mình), DISPATCHER, ADMIN
 *   POST /handovers/:handoverId/confirm DRIVER nhận        200 { data: Handover }
 *   POST /handovers/:handoverId/cancel  DISPATCHER, ADMIN   200 { data: Handover }
 *
 * Response tạo bàn giao chứa mã một lần nên được lưu MÃ HÓA trong bảng idempotency.
 */
import { Router } from "express";
import { pool } from "../../database/pool.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { AppError } from "../../common/errors.js";
import { parseOrBadRequest, sendIdempotentMutation, toAppError } from "../delivery/http.js";
import { ReasonRequestSchema } from "../delivery/schemas.js";
import { PageQuerySchema } from "../incidents/incidents.service.js";
import {
  ConfirmHandoverRequestSchema,
  CreateHandoverRequestSchema,
  HandoverIdParamsSchema
} from "./handovers.schemas.js";
import { cancelHandover, confirmHandover, createHandover, listHandovers } from "./handovers.service.js";

const router = Router();

router.post("/handovers", requireAuth, requireRole("DISPATCHER", "ADMIN"), async (req, res, next) => {
  try {
    const body = parseOrBadRequest(CreateHandoverRequestSchema, req.body);
    await sendIdempotentMutation(
      req,
      res,
      body,
      201,
      (conn, actor) => createHandover(conn, actor, body),
      { event: "handover.create", ids: { incidentId: body.incidentId } },
      { encryptResponse: true }
    );
  } catch (err) {
    next(toAppError(err, req.requestId));
  }
});

router.get("/handovers", requireAuth, requireRole("DRIVER", "DISPATCHER", "ADMIN"), async (req, res, next) => {
  try {
    if (!req.user) throw AppError.unauthenticated();
    const query = parseOrBadRequest(PageQuerySchema, req.query, "query");
    res.status(200).json(await listHandovers(pool, { id: req.user.id, role: req.user.role }, query));
  } catch (err) {
    next(err);
  }
});

router.post("/handovers/:handoverId/confirm", requireAuth, requireRole("DRIVER"), async (req, res, next) => {
  try {
    const { handoverId } = parseOrBadRequest(HandoverIdParamsSchema, req.params, "handoverId");
    const body = parseOrBadRequest(ConfirmHandoverRequestSchema, req.body);
    await sendIdempotentMutation(req, res, body, 200, (conn, actor) => confirmHandover(conn, actor, handoverId, body), {
      event: "handover.confirm",
      ids: { handoverId }
    });
  } catch (err) {
    next(toAppError(err, req.requestId));
  }
});

router.post(
  "/handovers/:handoverId/cancel",
  requireAuth,
  requireRole("DISPATCHER", "ADMIN"),
  async (req, res, next) => {
    try {
      const { handoverId } = parseOrBadRequest(HandoverIdParamsSchema, req.params, "handoverId");
      const body = parseOrBadRequest(ReasonRequestSchema, req.body);
      await sendIdempotentMutation(req, res, body, 200, (conn, actor) => cancelHandover(conn, actor, handoverId, body), {
        event: "handover.cancel",
        ids: { handoverId }
      });
    } catch (err) {
      next(toAppError(err, req.requestId));
    }
  }
);

export const handoversRouter = router;
