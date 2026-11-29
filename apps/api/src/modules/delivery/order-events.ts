/**
 * P4 — Cập nhật order (status, người giữ đơn, version) và ghi tracking event trong transaction đang mở.
 *
 * Điểm DUY NHẤT P4 ghi `orders` + `tracking_events`, dùng cho QS-08 (applyDeliveryAction) và QS-11
 * (incident/handover), để mọi thao tác cùng một cách: tăng version theo optimistic check, rồi ghi đúng một event.
 * public_message không chứa PII; lý do tự do chỉ vào internal_note.
 */
import { randomUUID } from "node:crypto";
import type { PoolConnection, ResultSetHeader } from "mysql2/promise";
import { DeliveryError } from "./delivery-error.js";

export interface OrderEventInput {
  readonly orderId: string;
  /** version đọc được khi khóa order FOR UPDATE. */
  readonly expectedVersion: number;
  /** Trạng thái đơn SAU thao tác; ghi vào orders.status và tracking_events.order_status. */
  readonly orderStatus: string;
  readonly actorId: string;
  readonly eventType: string;
  readonly publicMessage: string;
  readonly notes?: readonly string[];
  readonly now: Date;
  /** Có giá trị (kể cả null) khi thao tác đổi người giữ đơn; undefined thì giữ nguyên. */
  readonly currentDriverId?: string | null;
  /** Cho phép test cố định ID event. */
  readonly eventId?: string;
}

/**
 * Gộp ghi chú nội bộ, cắt theo KÝ TỰ (code point) cho vừa tracking_events.internal_note VARCHAR(1000).
 * Cắt theo đơn vị UTF-16 có thể tách đôi emoji thành surrogate lẻ và MySQL utf8mb4 sẽ từ chối ghi.
 */
export function toInternalNote(notes: readonly string[]): string | null {
  if (notes.length === 0) return null;
  return Array.from(notes.join("; ")).slice(0, 1000).join("");
}

export async function bumpOrderAndRecordEvent(conn: PoolConnection, input: OrderEventInput): Promise<void> {
  const setDriver = input.currentDriverId !== undefined;
  const [updated] = await conn.query<ResultSetHeader>(
    `UPDATE orders SET status = ?, ${setDriver ? "current_driver_id = ?, " : ""}version = version + 1, updated_at = ? ` +
      "WHERE id = ? AND version = ?",
    [
      input.orderStatus,
      ...(setDriver ? [input.currentDriverId] : []),
      input.now,
      input.orderId,
      input.expectedVersion
    ]
  );
  if (updated.affectedRows !== 1) {
    // Không xảy ra khi đã giữ FOR UPDATE; chặn để không ghi event cho cập nhật thất bại.
    throw new DeliveryError("INTERNAL_ERROR", "Cập nhật đơn hàng thất bại.", { reason: "VERSION_MISMATCH" });
  }
  await conn.query(
    "INSERT INTO tracking_events (id, order_id, actor_id, event_type, order_status, public_message, internal_note, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [
      input.eventId ?? randomUUID(),
      input.orderId,
      input.actorId,
      input.eventType,
      input.orderStatus,
      input.publicMessage,
      toInternalNote(input.notes ?? []),
      input.now
    ]
  );
}
