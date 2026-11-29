/**
 * P4 — Log nghiệp vụ JSON cho các thao tác phân công, giao hàng, sự cố, bàn giao (docs/02-architecture.md,
 * mục "Quan sát": log JSON gồm requestId, orderId, durationMs, outcome; không log token, mật khẩu, địa chỉ).
 *
 * Chỉ ghi các field trong danh sách cho phép dưới đây. KHÔNG BAO GIỜ ghi body request, nên mã bàn giao,
 * lý do giao thất bại/sự cố (có thể chứa số điện thoại, địa chỉ) và ghi chú không thể lọt vào log.
 */
import { AppError } from "../../common/errors.js";
import { DeliveryError } from "./delivery-error.js";

export type BusinessOutcome = "ok" | "replay" | "rejected" | "error";

export interface BusinessIds {
  orderId?: string;
  handoverId?: string;
  incidentId?: string;
}

export interface BusinessLogEntry extends BusinessIds {
  level: "info" | "warn" | "error";
  service: "api";
  module: "p4";
  /** Ví dụ `delivery.assign`, `handover.confirm`. */
  event: string;
  requestId?: string;
  actorId: string;
  actorRole: string;
  outcome: BusinessOutcome;
  durationMs: number;
  /** Trạng thái đơn hoặc bàn giao sau thao tác thành công. */
  status?: string;
  httpStatus?: number;
  code?: string;
  reason?: string;
  remainingAttempts?: number;
}

/** Lấy ID và trạng thái từ response thành công (Order, Incident, Handover, CreatedHandover). Không lấy mã. */
export function summarizeResult(data: unknown): BusinessIds & { status?: string } {
  if (typeof data !== "object" || data === null) return {};
  const d = data as Record<string, unknown>;
  if (typeof d.handover === "object" && d.handover !== null) return summarizeResult(d.handover);
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  if ("fromDriverId" in d) {
    return { handoverId: str(d.id), orderId: str(d.orderId), incidentId: str(d.incidentId), status: str(d.status) };
  }
  if ("reportedBy" in d) return { incidentId: str(d.id), orderId: str(d.orderId), status: str(d.status) };
  if ("trackingCode" in d) return { orderId: str(d.id), status: str(d.status) };
  return {};
}

/** Mã lỗi, HTTP status và các chi tiết an toàn (chỉ `reason`, `remainingAttempts`) từ lỗi nghiệp vụ. */
export function summarizeError(err: unknown): Pick<
  BusinessLogEntry,
  "outcome" | "httpStatus" | "code" | "reason" | "remainingAttempts"
> {
  let status = 500;
  let code = "INTERNAL_ERROR";
  let details: Readonly<Record<string, unknown>> | undefined;
  if (err instanceof DeliveryError) {
    status = err.httpStatus;
    code = err.code;
    details = err.details;
  } else if (err instanceof AppError) {
    status = err.status;
    code = err.code;
    details = err.details;
  }
  const reason = typeof details?.reason === "string" ? details.reason : undefined;
  const remaining = typeof details?.remainingAttempts === "number" ? details.remainingAttempts : undefined;
  return {
    outcome: status >= 500 ? "error" : "rejected",
    httpStatus: status,
    code,
    ...(reason ? { reason } : {}),
    ...(remaining !== undefined ? { remainingAttempts: remaining } : {})
  };
}

export function logBusinessEvent(entry: Omit<BusinessLogEntry, "level" | "service" | "module">): void {
  const level = entry.outcome === "error" ? "error" : entry.outcome === "rejected" ? "warn" : "info";
  const line = JSON.stringify({ level, service: "api", module: "p4", ...entry });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
