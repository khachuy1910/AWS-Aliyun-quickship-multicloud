/**
 * QS-11 (P4) — Sự cố (incident) khi tài xế đang giữ hàng (docs/03-domain.md, "Sự cố / bàn giao").
 *
 * - Chỉ driver của assignment active, đơn PICKED_UP/IN_TRANSIT, được mở incident.
 * - Tối đa một incident OPEN mỗi đơn (unique one_open_incident là lớp chặn thứ hai).
 * - Không đổi trạng thái đơn; tăng version và ghi event INCIDENT_REPORTED (lý do chỉ ở internal_note).
 *
 * Thứ tự khóa giống QS-08: orders → assignments → incidents.
 */
import { randomUUID } from "node:crypto";
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { DeliveryError } from "../delivery/delivery-error.js";
import { bumpOrderAndRecordEvent } from "../delivery/order-events.js";
import type { Actor } from "../delivery/delivery.service.js";
import type { ReasonRequest } from "../delivery/schemas.js";

export const INCIDENT_ALLOWED_STATUSES = ["PICKED_UP", "IN_TRANSIT"] as const;

export const PageQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
});
export type PageQuery = z.infer<typeof PageQuerySchema>;

export interface IncidentDto {
  id: string;
  orderId: string;
  reportedBy: string;
  reason: string;
  status: "OPEN" | "RESOLVED";
  createdAt: string;
}

interface IncidentRow extends RowDataPacket {
  id: string;
  order_id: string;
  reported_by: string;
  reason: string;
  status: "OPEN" | "RESOLVED";
  created_at: Date;
}

const INCIDENT_COLUMNS = "id, order_id, reported_by, reason, status, created_at";

export function toIncidentDto(row: IncidentRow): IncidentDto {
  return {
    id: row.id,
    orderId: row.order_id,
    reportedBy: row.reported_by,
    reason: row.reason,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString()
  };
}

const sameId = (a: string | null | undefined, b: string | null | undefined): boolean =>
  a != null && b != null && a.toLowerCase() === b.toLowerCase();

interface LockedOrder {
  id: string;
  status: string;
  version: number;
  currentDriverId: string | null;
  activeAssignmentId: string | null;
}

/**
 * Khóa order rồi assignment active (FOR UPDATE), kiểm tra bất biến current_driver_id.
 * Dùng chung cho incident và handover để giữ đúng thứ tự khóa.
 */
export async function lockOrderWithAssignment(conn: PoolConnection, orderId: string): Promise<LockedOrder> {
  const [orders] = await conn.query<RowDataPacket[]>(
    "SELECT id, status, version, current_driver_id FROM orders WHERE id = ? FOR UPDATE",
    [orderId]
  );
  const order = orders[0];
  if (!order) throw new DeliveryError("NOT_FOUND", "Không tìm thấy đơn hàng.");
  const [assignments] = await conn.query<RowDataPacket[]>(
    "SELECT id, driver_id FROM assignments WHERE order_id = ? AND ended_at IS NULL FOR UPDATE",
    [orderId]
  );
  const active = assignments[0] ?? null;
  const consistent =
    active === null ? order.current_driver_id === null : sameId(active.driver_id, order.current_driver_id);
  if (!consistent) {
    throw new DeliveryError("INTERNAL_ERROR", "Dữ liệu phân công không nhất quán.", {
      reason: "ASSIGNMENT_INVARIANT_VIOLATION"
    });
  }
  return {
    id: order.id,
    status: order.status,
    version: Number(order.version),
    currentDriverId: order.current_driver_id,
    activeAssignmentId: active?.id ?? null
  };
}

export async function createIncident(
  conn: PoolConnection,
  actor: Actor,
  orderId: string,
  body: ReasonRequest,
  deps: { now?: () => Date } = {}
): Promise<IncidentDto> {
  if (actor.role !== "DRIVER") {
    throw new DeliveryError("FORBIDDEN", "Vai trò hiện tại không được thực hiện thao tác này.");
  }
  const now = deps.now?.() ?? new Date();
  const order = await lockOrderWithAssignment(conn, orderId);

  // Driver không giữ đơn → 404 trước khi xét trạng thái (không lộ trạng thái đơn).
  if (!sameId(order.currentDriverId, actor.id)) {
    throw new DeliveryError("NOT_FOUND", "Không tìm thấy đơn hàng.");
  }
  if (!(INCIDENT_ALLOWED_STATUSES as readonly string[]).includes(order.status)) {
    throw new DeliveryError("STATE_CONFLICT", "Chỉ báo sự cố khi đã lấy hàng hoặc đang giao.", {
      currentStatus: order.status,
      expectedStatus: INCIDENT_ALLOWED_STATUSES
    });
  }

  const [open] = await conn.query<RowDataPacket[]>(
    "SELECT id FROM incidents WHERE order_id = ? AND status = 'OPEN' FOR UPDATE",
    [orderId]
  );
  if (open.length > 0) {
    throw new DeliveryError("STATE_CONFLICT", "Đơn hàng đã có sự cố đang mở.", {
      reason: "INCIDENT_ALREADY_OPEN",
      incidentId: open[0].id
    });
  }

  const id = randomUUID();
  try {
    await conn.query(
      "INSERT INTO incidents (id, order_id, reported_by, reason, status, created_at) VALUES (?, ?, ?, ?, 'OPEN', ?)",
      [id, orderId, actor.id, body.reason, now]
    );
  } catch (err) {
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") {
      throw new DeliveryError("STATE_CONFLICT", "Đơn hàng đã có sự cố đang mở.", { reason: "INCIDENT_ALREADY_OPEN" });
    }
    throw err;
  }

  await bumpOrderAndRecordEvent(conn, {
    orderId,
    expectedVersion: order.version,
    orderStatus: order.status,
    actorId: actor.id,
    eventType: "INCIDENT_REPORTED",
    publicMessage: "Đơn hàng gặp sự cố vận chuyển, đang được điều phối xử lý",
    notes: [`incidentId=${id}`, body.reason],
    now
  });

  return {
    id,
    orderId: order.id,
    reportedBy: actor.id,
    reason: body.reason,
    status: "OPEN",
    createdAt: now.toISOString()
  };
}

/** GET /incidents cho DISPATCHER/ADMIN: mọi trạng thái, mới nhất trước. */
export async function listIncidents(
  db: Pool | PoolConnection,
  query: PageQuery
): Promise<{ data: IncidentDto[]; meta: { page: number; pageSize: number; total: number } }> {
  const { page, pageSize } = query;
  const [rows] = await db.query<IncidentRow[]>(
    `SELECT ${INCIDENT_COLUMNS} FROM incidents ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    [pageSize, (page - 1) * pageSize]
  );
  const [[{ total }]] = await db.query<RowDataPacket[]>("SELECT COUNT(*) AS total FROM incidents");
  return { data: rows.map(toIncidentDto), meta: { page, pageSize, total: Number(total) } };
}
