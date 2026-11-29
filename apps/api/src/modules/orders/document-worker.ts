import crypto from 'node:crypto';
import { pool } from '../../database/pool.js';
import { z } from 'zod/v3';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';

export interface DocumentClient {
  render(jobId: string, payloadHash: string, snapshot: unknown): Promise<{ objectKey: string; sha256: string }>;
}

class InvalidDocumentRequest extends Error {
  readonly code = 'DOCUMENT_REQUEST_INVALID';
}

export class DefaultDocumentClient implements DocumentClient {
  private serviceUrl: string;

  constructor() {
    const url = new URL(process.env.DOCUMENT_SERVICE_URL || 'http://localhost:4000/internal/v1/documents');
    if (url.pathname === '/') url.pathname = '/internal/v1/documents';
    this.serviceUrl = url.href;
  }

  async render(jobId: string, payloadHash: string, snapshot: unknown): Promise<{ objectKey: string; sha256: string }> {
    const response = await fetch(this.serviceUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.INTERNAL_SERVICE_TOKEN || 'dev-internal-token'}`,
      },
      body: JSON.stringify({
        jobId,
        payloadHash,
        snapshot,
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (response.ok) {
      const json = z.object({ data: z.object({ objectKey: z.string(), sha256: z.string() }) }).parse(await response.json());
      return {
        objectKey: json.data.objectKey,
        sha256: json.data.sha256,
      };
    }
    if (response.status === 400) throw new InvalidDocumentRequest('Document service rejected the render request (HTTP 400)');
    throw new Error(`Document service returned HTTP ${response.status}`);
  }
}

/**
 * Document Worker Orchestrator (P3)
 * Polls document_jobs and orchestrates asynchronous rendering with Aliyun / P5 service.
 */
export class DocumentWorker {
  private isRunning = false;
  private intervalId: NodeJS.Timeout | null = null;
  private client: DocumentClient;

  constructor(client: DocumentClient = new DefaultDocumentClient()) {
    this.client = client;
  }

  start(pollIntervalMs = 5000) {
    if (this.isRunning) return;
    this.isRunning = true;
    console.log(`[DocumentWorker] Started polling worker (interval: ${pollIntervalMs}ms).`);
    
    this.intervalId = setInterval(async () => {
      try {
        await this.pollJobs();
      } catch (err) {
        console.error('[DocumentWorker] Polling error:', err instanceof Error ? err.message : String(err));
      }
    }, pollIntervalMs);
  }

  stop() {
    this.isRunning = false;
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    console.log('[DocumentWorker] Stopped polling worker.');
  }

  async pollJobs() {
    const connection = await pool.getConnection();
    try {
      // 1. Fetch pending or expired-lease jobs
      const [jobs] = await connection.query<RowDataPacket[]>(
        `SELECT id, order_id, payload_json, payload_hash, attempts
         FROM document_jobs
         WHERE (status = 'PENDING' AND next_attempt_at <= NOW(3))
            OR (status = 'PROCESSING' AND lease_until < NOW(3))
         LIMIT 5;`
      );

      if (jobs.length === 0) return;

      for (const job of jobs) {
        const leaseToken = crypto.randomUUID();
        const nextAttempts = job.attempts + 1;

        // 2. Claim job
        const [claimResult] = await connection.query<ResultSetHeader>(
          `UPDATE document_jobs
           SET status = 'PROCESSING',
               lease_token = ?,
               lease_until = DATE_ADD(NOW(3), INTERVAL 60 SECOND),
               attempts = ?,
               updated_at = NOW(3)
           WHERE id = ? AND attempts = ? AND ((status = 'PENDING' AND next_attempt_at <= NOW(3)) OR (status = 'PROCESSING' AND lease_until < NOW(3)));`,
          [leaseToken, nextAttempts, job.id, job.attempts]
        );

        if (claimResult.affectedRows === 0) {
          // Job was claimed by another worker instance
          continue;
        }

        console.log(`[DocumentWorker] Processing job ${job.id} for order ${job.order_id} (attempt #${nextAttempts})...`);

        try {
          const snapshot = typeof job.payload_json === 'string'
            ? JSON.parse(job.payload_json)
            : job.payload_json;

          // 3. Call document renderer
          const result = await this.client.render(job.id, job.payload_hash, snapshot);

          // 4. Mark job as READY
          await connection.query(
            `UPDATE document_jobs
             SET status = 'READY',
                 object_key = ?,
                 sha256 = ?,
                 lease_token = NULL,
                 lease_until = NULL,
                 last_error_code = NULL,
                 updated_at = NOW(3)
             WHERE id = ? AND status = 'PROCESSING' AND lease_token = ?;`,
            [result.objectKey, result.sha256, job.id, leaseToken]
          );

        } catch (renderError) {
          console.error(`[DocumentWorker] Job ${job.id} failed:`, renderError instanceof Error ? renderError.message : String(renderError));
          const isFinalFailure = renderError instanceof InvalidDocumentRequest || nextAttempts >= 3;
          const status = isFinalFailure ? 'FAILED' : 'PENDING';

          await connection.query(
            `UPDATE document_jobs
             SET status = ?,
                 last_error_code = ?,
                 lease_token = NULL,
                 lease_until = NULL,
                 next_attempt_at = DATE_ADD(NOW(3), INTERVAL 1 MINUTE),
                 updated_at = NOW(3)
             WHERE id = ? AND status = 'PROCESSING' AND lease_token = ?;`,
            [status, renderError instanceof Error && 'code' in renderError && typeof renderError.code === 'string' ? renderError.code : 'RENDER_FAILED', job.id, leaseToken]
          );
        }
      }
    } finally {
      connection.release();
    }
  }
}

export const documentWorker = new DocumentWorker();
