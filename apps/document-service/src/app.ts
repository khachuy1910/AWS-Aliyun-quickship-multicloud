import express, { type Express } from "express";
import { randomUUID } from "node:crypto";
import { accessSync, constants } from "node:fs";

export interface DocumentAppOptions {
  checkStorageReady?: () => Promise<boolean>;
}

export async function defaultCheckStorageReady(
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  const mode = env.FILE_STORAGE ?? "local";

  if (mode === "local") {
    const dir = env.LOCAL_STORAGE_DIR;
    if (!dir) return false;
    try {
      accessSync(dir, constants.R_OK | constants.W_OK);
      return true;
    } catch {
      return false;
    }
  }

  if (mode === "oss") {
    return Boolean(
      env.OSS_REGION &&
        env.OSS_ENDPOINT &&
        env.OSS_BUCKET &&
        env.OSS_ACCESS_KEY_ID &&
        env.OSS_ACCESS_KEY_SECRET
    );
  }

  return false;
}

export function createDocumentApp(options: DocumentAppOptions = {}): Express {
  const checkStorageReady = options.checkStorageReady ?? (() => defaultCheckStorageReady());
  const app = express();
  app.use(express.json({ limit: "1mb" }));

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
          service: "document-service",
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
      const storageOk = await checkStorageReady();
      if (!storageOk) {
        res.status(503).json({
          error: {
            code: "DEPENDENCY_UNAVAILABLE",
            message: "Storage configuration is not ready",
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
          message: "Storage readiness check failed",
          requestId: res.locals.requestId
        }
      });
    }
  });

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