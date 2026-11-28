
import type {
  RenderDocumentRequest
} from "./document.schema.js";

import type {
  DocumentStorage,
  DocumentJobMetadata
} from "./storage.js";

import { StorageError } from "./storage.js";

import {
  sha256Hex,
  verifyPayloadHash
} from "./payload-hash.js";

import { renderDocumentPdf } from "./pdf.js";
import { buildTrackingUrl } from "./qr.js";

export interface RenderedDocument {
  jobId: string;
  objectKey: string;
  sha256: string;
}

export class DocumentServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "DocumentServiceError";
  }
}

export class DocumentService {
  constructor(
    private readonly storage: DocumentStorage,
    private readonly publicAppUrl: string,
    private readonly renderPdf = renderDocumentPdf
  ) {}

  async download(orderId: string, jobId: string) {
    const job = await this.storage.getJob(jobId);
    if (!job || job.orderId !== orderId || job.objectKey !== `documents/${orderId}/${jobId}.pdf`) {
      throw new DocumentServiceError(404, "NOT_FOUND", "Document not found");
    }
    if (!this.storage.signPdfDownload) {
      throw new DocumentServiceError(503, "DEPENDENCY_UNAVAILABLE", "PDF signing is unavailable");
    }
    const ttlSeconds = 300;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    const url = await this.storage.signPdfDownload(job.objectKey, ttlSeconds);
    return { url, expiresAt };
  }

  async render(
    request: RenderDocumentRequest
  ): Promise<RenderedDocument> {
    const {
      jobId,
      payloadHash,
      snapshot
    } = request;

    if (!verifyPayloadHash(snapshot, payloadHash)) {
      throw new DocumentServiceError(
        400,
        "VALIDATION_ERROR",
        "Payload hash does not match snapshot"
      );
    }

    const expectedTrackingUrl = buildTrackingUrl(
      this.publicAppUrl,
      snapshot.trackingCode
    );

    if (
      snapshot.trackingUrl !== expectedTrackingUrl
    ) {
      throw new DocumentServiceError(
        400,
        "VALIDATION_ERROR",
        "Tracking URL does not match configuration"
      );
    }

    const normalizedJobId = jobId.toLowerCase();

    const orderId =
      snapshot.orderId.toLowerCase();

    const objectKey =
      `documents/${orderId}/${normalizedJobId}.pdf`;

    const metadata: DocumentJobMetadata = {
      jobId: normalizedJobId,
      orderId,
      payloadHash,
      objectKey
    };

    try {
      const storedJob =
        await this.storage.reserveJob(metadata);

      if (
        storedJob.payloadHash !== payloadHash ||
        storedJob.orderId !== orderId ||
        storedJob.objectKey !== objectKey
      ) {
        throw new DocumentServiceError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "Job ID already belongs to another payload"
        );
      }

      let content =
        await this.storage.readPdf(objectKey);

      if (content === null) {
        const generatedPdf =
          await this.renderPdf(
            snapshot,
            this.publicAppUrl
          );

        await this.storage.writePdfIfAbsent(
          objectKey,
          generatedPdf
        );

        content =
          await this.storage.readPdf(objectKey);
      }

      if (content === null) {
        throw new StorageError(
          "Stored PDF is unavailable"
        );
      }

      return {
        jobId,
        objectKey,
        sha256: sha256Hex(content)
      };
    } catch (error) {
      if (error instanceof DocumentServiceError) {
        throw error;
      }

      if (error instanceof StorageError) {
        throw new DocumentServiceError(
          503,
          "DEPENDENCY_UNAVAILABLE",
          "Document storage is unavailable"
        );
      }

      throw new DocumentServiceError(
        500,
        "INTERNAL_ERROR",
        "Unable to render document"
      );
    }
  }
}

