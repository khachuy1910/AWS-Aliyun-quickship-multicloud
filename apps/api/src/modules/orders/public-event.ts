/**
 * Ánh xạ tracking_events → PublicEvent của contracts/openapi.json: { type, status, message, createdAt }.
 *
 * Dùng chung cho timeline nội bộ (GET /orders/{id}/timeline) và tra cứu công khai (GET /tracking/{code}).
 * Không bao giờ trả actor_id hay internal_note: internal_note chứa lý do giao thất bại, sự cố, ghi chú bàn
 * giao, có thể có thông tin cá nhân (docs/03-domain.md, docs/04-data.md).
 */
import type { RowDataPacket } from "mysql2/promise";

export interface PublicEventDto {
  type: string;
  status: string;
  message: string;
  createdAt: string;
}

/** Cột duy nhất được đọc; không SELECT internal_note/actor_id để không thể lỡ trả ra. */
export const PUBLIC_EVENT_COLUMNS = "event_type, order_status, public_message, created_at";

export function toPublicEvent(row: RowDataPacket): PublicEventDto {
  return {
    type: row.event_type,
    status: row.order_status,
    message: row.public_message,
    createdAt: new Date(row.created_at).toISOString()
  };
}
