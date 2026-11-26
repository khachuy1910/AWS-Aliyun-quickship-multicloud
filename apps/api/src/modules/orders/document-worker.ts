import crypto from 'node:crypto';
import { pool } from '../../database/pool.js';
import { z } from 'zod/v3';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';

export interface DocumentClient {
  render(jobId: string, payloadHash: string, snapshot: unknown): Promise<{ objectKey: string; sha256: string }>;
}

/**
 * Default Document Service Client with Mock Fallback (P5 integration boundary)
 * Allows local development and testing even when Aliyun / P5 service is not running.
 */
export class DefaultDocumentClient implements DocumentClient {
  private serviceUrl: string;

  constructor() {
    this.serviceUrl = process.env.DOCUMENT_SERVICE_URL || 'http://localhost:4000/internal/v1/documents';
  }

  async render(jobId: string, payloadHash: string, snapshot: unknown): Promise<{ objectKey: string; sha256: string }> {
    try {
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
        signal: AbortSignal.timeout(5000),
      });

      if (response.ok) {
        const json = z.object({ data: z.object({ objectKey: z.string(), sha256: z.string() }) }).parse(await response.json());
        return {
          objectKey: json.data.objectKey,
          sha256: json.data.sha256,
        };
      }
      throw new Error(`Document service returned HTTP ${response.status}`);
    } catch (err) {
      // In development or when Aliyun/P5 is unavailable, gracefully mock so createOrder is never blocked!
      if (process.env.NODE_ENV !== 'production' || !process.env.DOCUMENT_SERVICE_URL) {
        console.warn(`[DocumentWorker] [MOCK_FALLBACK] P5 Document Service offline (${err instanceof Error ? err.message : String(err)}). Using mock document.`);
        return {
          objectKey: `mock/documents/${jobId}.pdf`,
          sha256: crypto.createHash('sha256').update(`mock-pdf-content-${jobId}`).digest('hex'),
        };
      }
      throw err;
    }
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
           WHERE id = ? AND (status = 'PENDING' OR (status = 'PROCESSING' AND lease_until < NOW(3)));`,
          [leaseToken, nextAttempts, job.id]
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
             WHERE id = ?;`,
            [result.objectKey, result.sha256, job.id]
          );

          console.log(`[DocumentWorker] Job ${job.id} READY. Object key: ${result.objectKey}`);
        } catch (renderError) {
          console.error(`[DocumentWorker] Job ${job.id} failed:`, renderError instanceof Error ? renderError.message : String(renderError));
          const isFinalFailure = nextAttempts >= 3;
          const status = isFinalFailure ? 'FAILED' : 'PENDING';

          await connection.query(
            `UPDATE document_jobs
             SET status = ?,
                 last_error_code = ?,
                 lease_token = NULL,
                 lease_until = NULL,
                 next_attempt_at = DATE_ADD(NOW(3), INTERVAL 1 MINUTE),
                 updated_at = NOW(3)
             WHERE id = ?;`,
            [status, renderError instanceof Error && 'code' in renderError && typeof renderError.code === 'string' ? renderError.code : 'RENDER_FAILED', job.id]
          );
        }
      }
    } finally {
      connection.release();
    }
  }
}

export const documentWorker = new DocumentWorker();
