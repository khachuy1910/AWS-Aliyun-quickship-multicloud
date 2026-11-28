/**
 * QS-08 (P4) — GET /api/v1/drivers: danh sách tài xế active cho DISPATCHER/ADMIN.
 * Query lạ bị từ chối (400). Response `{ data: User[], meta: { page, pageSize, total } }`.
 */
import { Router } from "express";
import { pool } from "../../database/pool.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { parseOrBadRequest } from "../delivery/http.js";
import { DriversQuerySchema, listActiveDrivers } from "./drivers.service.js";

const router = Router();

router.get("/", requireAuth, requireRole("DISPATCHER", "ADMIN"), async (req, res, next) => {
  try {
    const query = parseOrBadRequest(DriversQuerySchema, req.query, "query");
    res.status(200).json(await listActiveDrivers(pool, query));
  } catch (err) {
    next(err);
  }
});

export const driversRouter = router;
