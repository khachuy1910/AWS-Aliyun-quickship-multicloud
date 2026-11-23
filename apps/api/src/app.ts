import express, { type Express } from "express";
import cors from "cors";
import { randomUUID } from "node:crypto";

export interface ApiAppOptions {
  checkDbReady: () => Promise<boolean>;
  corsOrigin?: string;
}

export function createApiApp({ checkDbReady, corsOrigin }: ApiAppOptions): Express {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  if (corsOrigin) {
    app.use(cors({ origin: corsOrigin }));
  }

  app.use((req, res, next) => {
    const incomingId = req.header("x-request-id");
    const requestId = incomingId && incomingId.length <= 128 ? incomingId : randomUUID();
    res.locals.requestId = requestId;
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