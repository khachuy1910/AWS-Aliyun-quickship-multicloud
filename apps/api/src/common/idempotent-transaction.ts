/**
 * Idempotency lưu trong CÙNG transaction với mutation (docs/05-api-integration.md).
 *
 * Khác `idempotency.ts` (middleware ghi response sau khi trả, ngoài transaction), helper này dành cho
 * mutation cần đảm bảo "retry không tạo trùng nghiệp vụ" kể cả khi hai request cùng key đến đồng thời:
 *
 *   1. Mở transaction, INSERT bản ghi giữ chỗ (response_status = 0) theo scope_hash.
 *      Request đồng thời cùng scope sẽ bị chặn ở INSERT (khóa unique) cho tới khi request đầu kết thúc.
 *   2. Nếu đã có bản ghi: khóa bản ghi (FOR UPDATE). Còn hạn → so request hash: khác → 409
 *      IDEMPOTENCY_CONFLICT, giống → trả lại response đã lưu. Hết hạn → ghi đè và xử lý như mới.
 *   3. Chạy mutation trên cùng connection, lưu response 2xx, commit một lần.
 *   4. Mutation lỗi → rollback, bản ghi giữ chỗ biến mất: lỗi không được cache.
 *
 * Không dùng DELETE bản ghi hết hạn trước INSERT: DELETE không khớp dòng nào sẽ giữ gap lock và hai
 * request đồng thời có thể deadlock khi cùng INSERT vào khoảng đó.
 *
 * scope = (actorId, method, path, key), cùng công thức với `idempotency.ts` để không có hai cách tính.
 *
 * Tùy chọn cho QS-11:
 * - `encryptResponse`: response lưu dạng AES-256-GCM (response-crypto.ts), replay giải mã lại.
 * - Mutation ném `CommitAndThrow`: commit thay đổi đã làm (ví dụ tăng số lần nhập sai mã) nhưng KHÔNG lưu
 *   response, rồi trả lỗi bên trong. Lần gửi lại cùng key sẽ chạy lại thật.
 */
import crypto from "node:crypto";
import type { Request } from "express";
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import { canonicalJsonStringify } from "./canonical-json.js";
import { config } from "./config.js";
import { AppError } from "./errors.js";
import { decodeEncryptionKey, decryptJson, encryptJson, isEncryptedWrapper } from "./response-crypto.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface IdempotencyScope {
  readonly actorId: string;
  readonly method: string;
  readonly path: string;
  readonly key: string;
  /** Body đã validate; request hash tính trên canonical JSON của body (vắng mặt → `{}`). */
  readonly body: unknown;
}

export interface IdempotentOptions {
  /** Lưu response dạng mã hóa (bắt buộc với response chứa mã bàn giao). */
  readonly encryptResponse?: boolean;
}

/**
 * Mutation ném lỗi này khi cần giữ lại thay đổi trong DB dù request thất bại
 * (docs/03-domain.md: "Mã sai làm tăng attempts phải được commit ngay cả khi trả lỗi").
 */
export class CommitAndThrow extends Error {
  constructor(readonly error: unknown) {
    super("CommitAndThrow");
    this.name = "CommitAndThrow";
  }
}

export interface IdempotentResult<T> {
  readonly status: number;
  readonly body: T;
  /** true khi trả lại response đã lưu, không chạy mutation lần nữa. */
  readonly replayed: boolean;
}

/** Header Idempotency-Key bắt buộc, định dạng UUID (contracts/openapi.json). */
export function readIdempotencyKey(req: Request): string {
  const key = req.header("Idempotency-Key")?.trim();
  if (!key || !UUID_RE.test(key)) {
    throw AppError.badRequest("Thiếu hoặc sai định dạng Idempotency-Key.", {
      "Idempotency-Key": ["Bắt buộc, định dạng UUID"]
    });
  }
  return key.toLowerCase();
}

const sha256 = (text: string): string => crypto.createHash("sha256").update(text, "utf8").digest("hex");

export function idempotencyHashes(scope: IdempotencyScope): { scopeHash: string; requestHash: string } {
  return {
    scopeHash: sha256(`${scope.actorId}:${scope.method.toUpperCase()}:${scope.path}:${scope.key}`),
    requestHash: sha256(canonicalJsonStringify(scope.body ?? {}))
  };
}

interface StoredRecord extends RowDataPacket {
  request_hash: string;
  response_status: number;
  response_body: unknown;
  expired: number;
}

export async function runIdempotentTransaction<T>(
  pool: Pool,
  scope: IdempotencyScope,
  successStatus: number,
  mutate: (conn: PoolConnection) => Promise<T>,
  options: IdempotentOptions = {}
): Promise<IdempotentResult<T>> {
  const { scopeHash, requestHash } = idempotencyHashes(scope);
  const ttlHours = config.idempotency.ttlHours;
  // Kiểm tra khóa trước khi làm gì: thiếu cấu hình thì không được tạo mã rồi lưu dạng rõ.
  const encryptionKey = options.encryptResponse ? decodeEncryptionKey(config.idempotency.encryptionKey) : null;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const reserved = await tryReserve(conn, scopeHash, scope.actorId, requestHash, ttlHours);
    if (!reserved) {
      const [rows] = await conn.query<StoredRecord[]>(
        "SELECT request_hash, response_status, response_body, expires_at <= NOW(3) AS expired " +
          "FROM idempotency_records WHERE scope_hash = ? FOR UPDATE",
        [scopeHash]
      );
      const record = rows[0];
      if (!record) {
        // Bản ghi vừa bị dọn giữa INSERT và SELECT: hiếm, để client thử lại cùng key.
        throw AppError.idempotencyConflict("Yêu cầu cùng Idempotency-Key đang được xử lý. Vui lòng thử lại.");
      }
      if (Number(record.expired) === 1) {
        await conn.query(
          "UPDATE idempotency_records SET actor_id = ?, request_hash = ?, response_status = 0, " +
            "response_body = JSON_OBJECT(), created_at = NOW(3), expires_at = DATE_ADD(NOW(3), INTERVAL ? HOUR) " +
            "WHERE scope_hash = ?",
          [scope.actorId, requestHash, ttlHours, scopeHash]
        );
      } else {
        await conn.rollback();
        if (record.request_hash !== requestHash) {
          throw AppError.idempotencyConflict("Khóa Idempotency-Key đã được sử dụng với nội dung yêu cầu khác.");
        }
        let body = typeof record.response_body === "string" ? JSON.parse(record.response_body) : record.response_body;
        if (isEncryptedWrapper(body)) {
          body = decryptJson(body, encryptionKey ?? decodeEncryptionKey(config.idempotency.encryptionKey), scopeHash);
        }
        return { status: Number(record.response_status), body: body as T, replayed: true };
      }
    }

    let body: T;
    try {
      body = await mutate(conn);
    } catch (err) {
      if (!(err instanceof CommitAndThrow)) throw err;
      // Giữ thay đổi nghiệp vụ, bỏ bản ghi giữ chỗ để lỗi không bị cache.
      await conn.query("DELETE FROM idempotency_records WHERE scope_hash = ?", [scopeHash]);
      await conn.commit();
      throw err.error;
    }
    const stored = encryptionKey ? encryptJson(body, encryptionKey, scopeHash) : body;
    await conn.query("UPDATE idempotency_records SET response_status = ?, response_body = ? WHERE scope_hash = ?", [
      successStatus,
      JSON.stringify(stored),
      scopeHash
    ]);
    await conn.commit();
    return { status: successStatus, body, replayed: false };
  } catch (err) {
    // Sau commit, rollback là no-op; lỗi bên trong CommitAndThrow đi tiếp ra ngoài.
    await conn.rollback().catch(() => undefined);
    throw err;
  } finally {
    conn.release();
  }
}

/** INSERT bản ghi giữ chỗ; trả false nếu scope đã có bản ghi (đã commit bởi request khác). */
async function tryReserve(
  conn: PoolConnection,
  scopeHash: string,
  actorId: string,
  requestHash: string,
  ttlHours: number
): Promise<boolean> {
  try {
    await conn.query(
      "INSERT INTO idempotency_records (scope_hash, actor_id, request_hash, response_status, response_body, " +
        "created_at, expires_at) VALUES (?, ?, ?, 0, JSON_OBJECT(), NOW(3), DATE_ADD(NOW(3), INTERVAL ? HOUR))",
      [scopeHash, actorId, requestHash, ttlHours]
    );
    return true;
  } catch (err) {
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") return false;
    throw err;
  }
}
