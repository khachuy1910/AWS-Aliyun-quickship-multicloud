import { proofsRouter } from './modules/proofs/proofs.routes.js';
import express, { type Express } from "express";
import cors from "cors";
import { randomUUID } from "node:crypto";
import { authRouter } from "./modules/auth/auth.routes.js";
import { usersRouter } from "./modules/users/users.routes.js";
import { ordersRouter } from "./modules/orders/orders.routes.js";
import { trackingRouter } from "./modules/tracking/tracking.routes.js";
import { deliveryRouter } from "./modules/delivery/delivery.routes.js";
import { driversRouter } from "./modules/assignments/drivers.routes.js";
import { incidentsRouter } from "./modules/incidents/incidents.routes.js";
import { handoversRouter } from "./modules/handovers/handovers.routes.js";
import { errorHandlerMiddleware } from "./middleware/error-handler.js";
import { pool } from "./database/pool.js";

export interface ApiAppOptions {
  checkDbReady: () => Promise<boolean>;
  corsOrigin?: string;
}

export function createApiApp({ checkDbReady, corsOrigin }: ApiAppOptions): Express {
  const app = express();
  if (process.env.BEHIND_NGINX === "true") app.set("trust proxy", 1);
  app.use(express.json({ limit: "1mb" }));

  if (corsOrigin) {
    app.use(cors({ origin: corsOrigin, credentials: true, exposedHeaders: ["X-Request-Id", "Idempotent-Replay"] }));
  }

  app.use((req, res, next) => {
    const incomingId = req.header("x-request-id");
    const requestId = incomingId && incomingId.length <= 128 ? incomingId : randomUUID();
    res.locals.requestId = requestId;
    req.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);

    const start = Date.now();
    res.on("finish", () => {
      console.log(
        JSON.stringify({
          level: "info",
          service: "api",
          requestId,
          method: req.method,
          path: req.path,
          statusCode: res.statusCode,
          durationMs: Date.now() - start,
          outcome: res.statusCode < 400 ? "ok" : "error"
        })
      );
    });
    next();
  });

  // [BOOTSTRAP SKELETON - QS-01] Health endpoints khớp contracts/openapi.json
  app.get("/health/live", (_req, res) => {
    res.status(200).json({ data: { status: "ok" } });
  });

  app.get("/health/ready", async (_req, res) => {
    try {
      const dbOk = await checkDbReady();
      if (!dbOk) {
        res.status(503).json({
          error: {
            code: "DEPENDENCY_UNAVAILABLE",
            message: "Database connection is not ready",
            requestId: res.locals.requestId
          }
        });
        return;
      }
      res.status(200).json({ data: { status: "ok" } });
    } catch {
      res.status(503).json({
        error: {
          code: "DEPENDENCY_UNAVAILABLE",
          message: "Database check failed",
          requestId: res.locals.requestId
        }
      });
    }
  });

  // Route 404 chuẩn envelope
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/users", usersRouter);
  app.use("/api/v1/orders", ordersRouter);
  // QS-08 (P4): assign/reassign/pickup/start-delivery/deliver/fail-delivery/retry-delivery/return
  app.use("/api/v1/orders", deliveryRouter);
  app.use("/api/v1/drivers", driversRouter);
  // QS-11 (P4): /orders/:orderId/incidents, /incidents, /handovers...
  app.use("/api/v1", proofsRouter);
  app.use("/api/v1", incidentsRouter);
  app.use("/api/v1", handoversRouter);
  app.use("/api/v1/tracking", trackingRouter);
  app.use(errorHandlerMiddleware);
  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Route not found",
        requestId: res.locals.requestId
      }
    });
  });

  return app;
}

export const app = createApiApp({
  corsOrigin: process.env.CORS_ORIGIN,
  checkDbReady: async () => { await pool.query("SELECT 1"); return true; }
});
