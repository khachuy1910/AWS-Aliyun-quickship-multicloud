/**
 * QS-08 (P4) — Ánh xạ dòng `orders` (snake_case) sang `Order` DTO của OpenAPI (camelCase).
 *
 * TẠM THỜI trong module delivery: Order thuộc module orders của P3. Khi P3 có mapper dùng chung,
 * thay bằng mapper đó và xóa file này để không có hai cách map. Quy tắc theo docs/04-data.md:
 * không SELECT * trả thẳng; note NULL thì bỏ field; currentDriverId luôn có mặt (nullable).
 */
import type { OrderStatus } from "./state-machine.js";

/** Danh sách cột đọc từ orders, dùng chung cho mọi SELECT của module (không SELECT *). */
export const ORDER_COLUMNS =
  "id, tracking_code, sender_id, current_driver_id, pickup_contact_name, pickup_phone, pickup_address, " +
  "recipient_name, recipient_phone, delivery_address, weight_gram, fee_vnd, note, status, version, " +
  "created_at, updated_at";

export interface OrderRow {
  id: string;
  tracking_code: string;
  sender_id: string;
  current_driver_id: string | null;
  pickup_contact_name: string;
  pickup_phone: string;
  pickup_address: string;
  recipient_name: string;
  recipient_phone: string;
  delivery_address: string;
  weight_gram: number;
  fee_vnd: number;
  note: string | null;
  status: OrderStatus;
  version: number;
  created_at: Date;
  updated_at: Date;
}

export interface OrderDto {
  id: string;
  trackingCode: string;
  senderId: string;
  currentDriverId: string | null;
  pickupContactName: string;
  pickupPhone: string;
  pickupAddress: string;
  recipientName: string;
  recipientPhone: string;
  deliveryAddress: string;
  weightGram: number;
  feeVnd: number;
  note?: string;
  status: OrderStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export function toOrderDto(row: OrderRow): OrderDto {
  const dto: OrderDto = {
    id: row.id,
    trackingCode: row.tracking_code,
    senderId: row.sender_id,
    currentDriverId: row.current_driver_id,
    pickupContactName: row.pickup_contact_name,
    pickupPhone: row.pickup_phone,
    pickupAddress: row.pickup_address,
    recipientName: row.recipient_name,
    recipientPhone: row.recipient_phone,
    deliveryAddress: row.delivery_address,
    weightGram: Number(row.weight_gram),
    feeVnd: Number(row.fee_vnd),
    status: row.status,
    version: Number(row.version),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  };
  if (row.note !== null) dto.note = row.note;
  return dto;
}
