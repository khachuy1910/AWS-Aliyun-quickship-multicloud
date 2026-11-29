/**
 * QS-11 (P4) — Route sự cố, mount tại /api/v1:
 *   POST /orders/:orderId/incidents   DRIVER đang giữ đơn, body ReasonRequest, 201 { data: Incident }
 *   GET  /incidents                   DISPATCHER, ADMIN, page/pageSize
 */
import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { parseOrBadRequest, sendIdempotentMutation, toAppError } from "../delivery/http.js";
import { OrderIdParamsSchema, ReasonRequestSchema } from "../delivery/schemas.js";
import { PageQuerySchema, createIncident, listIncidents } from "./incidents.service.js";
import { pool } from "../../database/pool.js";

const router = Router();

router.post("/orders/:orderId/incidents", requireAuth, requireRole("DRIVER"), async (req, res, next) => {
  try {
    const { orderId } = parseOrBadRequest(OrderIdParamsSchema, req.params, "orderId");
    const body = parseOrBadRequest(ReasonRequestSchema, req.body);
    await sendIdempotentMutation(req, res, body, 201, (conn, actor) => createIncident(conn, actor, orderId, body), {
      event: "incident.report",
      ids: { orderId }
    });
  } catch (err) {
    next(toAppError(err, req.requestId));
  }
});

router.get("/incidents", requireAuth, requireRole("DISPATCHER", "ADMIN"), async (req, res, next) => {
  try {
    const query = parseOrBadRequest(PageQuerySchema, req.query, "query");
    res.status(200).json(await listIncidents(pool, query));
  } catch (err) {
    next(err);
  }
});

export const incidentsRouter = router;
