import {
  createOssDocumentStorage
} from "./oss-storage.js";

import express, {
  type Express,
  type ErrorRequestHandler
} from "express";

import { randomUUID } from "node:crypto";
import { accessSync, constants } from "node:fs";

import {
  DocumentService
} from "./document.service.js";

import {
  LocalDocumentStorage
} from "./local-storage.js";

import {
  createDocumentRouter
} from "./document.route.js";

import { buildTrackingUrl } from "./qr.js";

export interface DocumentAppOptions {
  checkStorageReady?: () => Promise<boolean>;
  documentService?: DocumentService;
  serviceToken?: string;
}

export async function defaultCheckStorageReady(
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  const mode = env.FILE_STORAGE ?? "local";

  if (mode === "local") {
    const dir = env.LOCAL_STORAGE_DIR;

    if (!dir) return false;

    try {
      accessSync(
        dir,
        constants.R_OK | constants.W_OK
      );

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


function createDefaultDocumentService(
  env: NodeJS.ProcessEnv = process.env
): DocumentService | undefined {
  const mode = env.FILE_STORAGE ?? "local";

  const publicAppUrl = env.PUBLIC_APP_URL;

  if (!publicAppUrl) {
    return undefined;
  }

  try {
    buildTrackingUrl(
      publicAppUrl,
      "abcdefghijklmnopqrstuv"
    );

    if (mode === "local") {
      const directory = env.LOCAL_STORAGE_DIR;

      if (!directory) {
        return undefined;
      }

      return new DocumentService(
        new LocalDocumentStorage(directory),
        publicAppUrl
      );
    }

    if (mode === "oss") {
      const {
        OSS_REGION,
        OSS_ENDPOINT,
        OSS_BUCKET,
        OSS_ACCESS_KEY_ID,
        OSS_ACCESS_KEY_SECRET
      } = env;

      if (
        !OSS_REGION ||
        !OSS_ENDPOINT ||
        !OSS_BUCKET ||
        !OSS_ACCESS_KEY_ID ||
        !OSS_ACCESS_KEY_SECRET
      ) {
        return undefined;
      }

      const storage =
        createOssDocumentStorage({
          region: OSS_REGION,
          endpoint: OSS_ENDPOINT,
          bucket: OSS_BUCKET,
          accessKeyId: OSS_ACCESS_KEY_ID,
          accessKeySecret: OSS_ACCESS_KEY_SECRET
        });

      return new DocumentService(
        storage,
        publicAppUrl
      );
    }

    return undefined;
  } catch {
    return undefined;
  }
}



export function createDocumentApp(
  options: DocumentAppOptions = {}
): Express {
  const checkStorageReady =
    options.checkStorageReady ??
    (() => defaultCheckStorageReady());

  const documentService =
    options.documentService ??
    createDefaultDocumentService();

  const serviceToken =
    options.serviceToken ??
    process.env.INTERNAL_SERVICE_TOKEN;

  const app = express();

  app.use((req, res, next) => {
    const incomingId =
      req.header("x-request-id");

    const requestId =
      incomingId && incomingId.length <= 128
        ? incomingId
        : randomUUID();

    res.locals.requestId = requestId;

    res.setHeader(
      "X-Request-Id",
      requestId
    );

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
          outcome:
            res.statusCode < 400
              ? "ok"
              : "error"
        })
      );
    });

    next();
  });

  app.use(express.json({ limit: "1mb" }));

  app.get("/health/live", (_req, res) => {
    res.status(200).json({
      data: { status: "ok" }
    });
  });

  app.get("/health/ready", async (_req, res) => {
    try {
      const storageOk =
        await checkStorageReady();

      if (!storageOk) {
        res.status(503).json({
          error: {
            code: "DEPENDENCY_UNAVAILABLE",
            message:
              "Storage configuration is not ready",
            requestId: res.locals.requestId
          }
        });

        return;
      }

      res.status(200).json({
        data: { status: "ok" }
      });
    } catch {
      res.status(503).json({
        error: {
          code: "DEPENDENCY_UNAVAILABLE",
          message:
            "Storage readiness check failed",
          requestId: res.locals.requestId
        }
      });
    }
  });

  app.use(
    "/internal/v1",
    createDocumentRouter({
      serviceToken,
      documentService
    })
  );

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Route not found",
        requestId: res.locals.requestId
      }
    });
  });

  const handleError: ErrorRequestHandler = (
    error,
    _req,
    res,
    next
  ) => {
    if (res.headersSent) {
      next(error);
      return;
    }

    const status =
      error?.type === "entity.too.large"
        ? 413
        : error?.type === "entity.parse.failed"
          ? 400
          : 500;

    const code =
      status === 413
        ? "FILE_TOO_LARGE"
        : status === 400
          ? "VALIDATION_ERROR"
          : "INTERNAL_ERROR";

    const message =
      status === 413
        ? "Request body is too large"
        : status === 400
          ? "Invalid JSON request body"
          : "Internal server error";

    res.status(status).json({
      error: {
        code,
        message,
        requestId: res.locals.requestId
      }
    });
  };

  app.use(handleError);

  return app;
}
