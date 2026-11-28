/**
 * QS-08 (P4) — Lỗi nghiệp vụ của module delivery.
 *
 * Code và HTTP status lấy đúng danh sách trong docs/05-api-integration.md. Đây chỉ là lớp lỗi nội bộ
 * của module: khi error handler chung (P3, QS-02) có, chỉ cần ánh xạ DeliveryError sang envelope
 * `{ error: { code, message, details, requestId } }`; không phải hợp đồng mới.
 */
export type DeliveryErrorCode = "FORBIDDEN" | "NOT_FOUND" | "STATE_CONFLICT" | "INTERNAL_ERROR";

const STATUS_BY_CODE: Readonly<Record<DeliveryErrorCode, 403 | 404 | 409 | 500>> = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  STATE_CONFLICT: 409,
  INTERNAL_ERROR: 500
};

export class DeliveryError extends Error {
  readonly code: DeliveryErrorCode;
  readonly httpStatus: 403 | 404 | 409 | 500;
  readonly details?: Readonly<Record<string, unknown>>;

  constructor(code: DeliveryErrorCode, message: string, details?: Readonly<Record<string, unknown>>) {
    super(message);
    this.name = "DeliveryError";
    this.code = code;
    this.httpStatus = STATUS_BY_CODE[code];
    this.details = details;
  }
}
