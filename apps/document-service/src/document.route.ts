
import {
  Router,
  type Response
} from "express";

import { isValidServiceToken } from "./auth.js";
import { z } from "zod";

import {
  renderDocumentRequestSchema
} from "./document.schema.js";

import {
  DocumentService,
  DocumentServiceError
} from "./document.service.js";

export interface DocumentRouteOptions {
  serviceToken?: string | undefined;
  documentService?: DocumentService | undefined;
}

function sendError(
  res: Response,
  statusCode: number,
  code: string,
  message: string
): void {
  res.status(statusCode).json({
    error: {
      code,
      message,
      requestId: res.locals.requestId
    }
  });
}

export function createDocumentRouter(
  options: DocumentRouteOptions
): Router {
  const router = Router();

  router.get("/documents", async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!isValidServiceToken(req.header("authorization"), options.serviceToken)) {
      return sendError(res, 401, "UNAUTHENTICATED", "Invalid service token");
    }
    const parsed = z.strictObject({ orderId: z.uuidv4(), jobId: z.uuidv4() }).safeParse(req.query);
    if (!parsed.success) return sendError(res, 400, "VALIDATION_ERROR", "Invalid document IDs");
    if (!options.documentService) return sendError(res, 503, "DEPENDENCY_UNAVAILABLE", "Service unavailable");
    try {
      const { orderId, jobId } = parsed.data;
      const link = await options.documentService.download(orderId.toLowerCase(), jobId.toLowerCase());
      res.json({ data: link });
    } catch (error) {
      if (error instanceof DocumentServiceError) return sendError(res, error.statusCode, error.code, error.message);
      sendError(res, 503, "DEPENDENCY_UNAVAILABLE", "Unable to issue download link");
    }
  });

  router.post("/documents", async (req, res) => {
    if (
      !isValidServiceToken(
        req.header("authorization"),
        options.serviceToken
      )
    ) {
      sendError(
        res,
        401,
        "UNAUTHENTICATED",
        "Invalid service token"
      );

      return;
    }

    const parsed =
      renderDocumentRequestSchema.safeParse(req.body);

    if (!parsed.success) {
      sendError(
        res,
        400,
        "VALIDATION_ERROR",
        "Invalid document request"
      );

      return;
    }

    if (!options.documentService) {
      sendError(
        res,
        503,
        "DEPENDENCY_UNAVAILABLE",
        "Document service is not configured"
      );

      return;
    }

    const start = Date.now();

    try {
      const result =
        await options.documentService.render(
          parsed.data
        );

      console.log(
        JSON.stringify({
          level: "info",
          service: "document-service",
          requestId: res.locals.requestId,
          jobId: parsed.data.jobId,
          orderId: parsed.data.snapshot.orderId,
          durationMs: Date.now() - start,
          outcome: "ok"
        })
      );

      res.status(200).json({
        data: result
      });
    } catch (error) {
      const serviceError =
        error instanceof DocumentServiceError
          ? error
          : new DocumentServiceError(
              500,
              "INTERNAL_ERROR",
              "Unable to render document"
            );

      console.warn(
        JSON.stringify({
          level: "warn",
          service: "document-service",
          requestId: res.locals.requestId,
          jobId: parsed.data.jobId,
          orderId: parsed.data.snapshot.orderId,
          durationMs: Date.now() - start,
          outcome: "error",
          code: serviceError.code
        })
      );

      sendError(
        res,
        serviceError.statusCode,
        serviceError.code,
        serviceError.message
      );
    }
  });

  return router;
}
