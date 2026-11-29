/**
 * Mã hóa response idempotency chứa dữ liệu nhạy cảm (mã bàn giao một lần), docs/05-api-integration.md:
 * AES-256-GCM, khóa IDEMPOTENCY_ENCRYPTION_KEY (32 bytes, base64), khác JWT_SECRET/INTERNAL_SERVICE_TOKEN.
 *
 * Wrapper lưu trong idempotency_records.response_body:
 *   { "$enc": "aes-256-gcm", "iv": <base64 12 bytes>, "tag": <base64 16 bytes>, "ct": <base64> }
 * AAD là scope_hash, nên không thể chép ciphertext của scope này sang scope khác.
 */
import crypto from "node:crypto";
import { AppError } from "./errors.js";

export const ENCRYPTED_MARKER = "aes-256-gcm";

export interface EncryptedWrapper {
  readonly $enc: typeof ENCRYPTED_MARKER;
  readonly iv: string;
  readonly tag: string;
  readonly ct: string;
}

/** Giải mã khóa base64; sai độ dài hoặc thiếu → lỗi cấu hình (500, chỉ ghi log, không lộ ra client). */
export function decodeEncryptionKey(raw: string | undefined): Buffer {
  const key = raw ? Buffer.from(raw, "base64") : Buffer.alloc(0);
  if (key.length !== 32) {
    console.error(
      JSON.stringify({
        level: "error",
        service: "api",
        message: "IDEMPOTENCY_ENCRYPTION_KEY phải là 32 bytes mã hóa base64"
      })
    );
    throw AppError.internal();
  }
  return key;
}

export function encryptJson(value: unknown, key: Buffer, aad: string): EncryptedWrapper {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return {
    $enc: ENCRYPTED_MARKER,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ct: ct.toString("base64")
  };
}

export function isEncryptedWrapper(value: unknown): value is EncryptedWrapper {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Record<string, unknown>).$enc === ENCRYPTED_MARKER &&
    typeof (value as Record<string, unknown>).ct === "string"
  );
}

/** Sai khóa, sai AAD hoặc dữ liệu bị sửa → GCM ném lỗi, không trả nội dung giả. */
export function decryptJson(wrapper: EncryptedWrapper, key: Buffer, aad: string): unknown {
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(wrapper.iv, "base64"));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(wrapper.tag, "base64"));
  const plain = Buffer.concat([decipher.update(Buffer.from(wrapper.ct, "base64")), decipher.final()]);
  return JSON.parse(plain.toString("utf8"));
}
