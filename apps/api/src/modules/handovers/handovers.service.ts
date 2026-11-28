/**
 * QS-11 (P4) — Bàn giao đơn giữa hai tài xế bằng mã một lần (docs/03-domain.md, "Sự cố / bàn giao").
 *
 * - Tạo (DISPATCHER/ADMIN): chọn incident OPEN và driver active khác; trả mã 6 chữ số MỘT lần,
 *   DB chỉ lưu bcrypt hash; hết hạn sau 15 phút; tối đa một handover PENDING mỗi đơn.
 * - Xác nhận (DRIVER nhận): đúng mã → đóng assignment cũ, tạo assignment mới, đổi current_driver_id,
 *   resolve incident, event HANDOVER_COMPLETED, giữ nguyên trạng thái đơn.
 *   Sai mã → tăng failed_attempts và COMMIT (CommitAndThrow); lần sai thứ 5 → LOCKED.
 * - Hủy (DISPATCHER/ADMIN): PENDING → CANCELLED; incident vẫn OPEN để tạo bàn giao mới.
 * - Hết hạn luôn được xử lý trước khi kiểm tra unique PENDING hoặc trạng thái.
 *
 * Thứ tự khóa giống QS-08: orders → assignments → users → handovers → incidents.
 * Mọi luồng khóa order trước, nên deliver/return và confirm đồng thời chỉ có một luồng thắng (T15).
 */
import bcrypt from "bcrypt";
import { randomInt, randomUUID } from "node:crypto";
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import { CommitAndThrow } from "../../common/idempotent-transaction.js";
import { DeliveryError } from "../delivery/delivery-error.js";
import { requireActiveDriver, type Actor } from "../delivery/delivery.service.js";
import { bumpOrderAndRecordEvent } from "../delivery/order-events.js";
import type { ReasonRequest } from "../delivery/schemas.js";
import { lockOrderWithAssignment, type PageQuery } from "../incidents/incidents.service.js";
import type { ConfirmHandoverRequest, CreateHandoverRequest } from "./handovers.schemas.js";

export const HANDOVER_TTL_MS = 15 * 60 * 1000;
export const HANDOVER_MAX_ATTEMPTS = 5;
/** Mã 6 số chỉ sống 15 phút và khóa sau 5 lần sai: cost 10 đủ, giữ khóa order ngắn. */
const CODE_HASH_COST = 10;
/** Đơn đã lấy hàng và chưa kết thúc: người giữ hàng có thể cần bàn giao. */
export const HANDOVER_ALLOWED_STATUSES = ["PICKED_UP", "IN_TRANSIT", "DELIVERY_FAILED"] as const;

/** Đơn đã kết thúc: không còn ai giữ hàng nên không có gì để bàn giao. */
const FINISHED_LABELS: Readonly<Record<string, string>> = {
  DELIVERED: "đã giao thành công",
  RETURNED: "đã hoàn hàng",
  CANCELLED: "đã bị hủy"
};

export type HandoverStatus = "PENDING" | "CONFIRMED" | "EXPIRED" | "LOCKED" | "CANCELLED";

export interface HandoverDto {
  id: string;
  orderId: string;
  incidentId: string;
  fromDriverId: string;
  toDriverId: string;
  status: HandoverStatus;
  expiresAt: string;
  createdAt: string;
}

export interface CreatedHandoverDto {
  handover: HandoverDto;
  confirmationCode: string;
}

interface HandoverRow extends RowDataPacket {
  id: string;
  order_id: string;
  incident_id: string;
  from_driver_id: string;
  to_driver_id: string;
  created_by: string;
  code_hash: string;
  failed_attempts: number;
  status: HandoverStatus;
  expires_at: Date;
  created_at: Date;
}

const HANDOVER_COLUMNS =
  "id, order_id, incident_id, from_driver_id, to_driver_id, created_by, code_hash, failed_attempts, status, " +
  "expires_at, created_at";

export interface HandoverDeps {
  readonly now?: () => Date;
  /** Cho phép test cố định mã; production dùng CSPRNG. */
  readonly generateCode?: () => string;
}

const sameId = (a: string | null | undefined, b: string | null | undefined): boolean =>
  a != null && b != null && a.toLowerCase() === b.toLowerCase();

export function toHandoverDto(row: HandoverRow, status: HandoverStatus = row.status): HandoverDto {
  return {
    id: row.id,
    orderId: row.order_id,
    incidentId: row.incident_id,
    fromDriverId: row.from_driver_id,
    toDriverId: row.to_driver_id,
    status,
    expiresAt: new Date(row.expires_at).toISOString(),
    createdAt: new Date(row.created_at).toISOString()
  };
}

export function generateHandoverCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

async function findHandoverOrderId(conn: PoolConnection, handoverId: string): Promise<string> {
  const [rows] = await conn.query<RowDataPacket[]>("SELECT order_id FROM handovers WHERE id = ?", [handoverId]);
  if (!rows[0]) throw new DeliveryError("NOT_FOUND", "Không tìm thấy yêu cầu bàn giao.");
  return rows[0].order_id as string;
}

async function lockHandover(conn: PoolConnection, handoverId: string): Promise<HandoverRow> {
  const [rows] = await conn.query<HandoverRow[]>(`SELECT ${HANDOVER_COLUMNS} FROM handovers WHERE id = ? FOR UPDATE`, [
    handoverId
  ]);
  if (!rows[0]) throw new DeliveryError("NOT_FOUND", "Không tìm thấy yêu cầu bàn giao.");
  return rows[0];
}

const isExpired = (row: HandoverRow, now: Date): boolean =>
  row.status === "PENDING" && new Date(row.expires_at).getTime() <= now.getTime();

function notPendingError(status: HandoverStatus): DeliveryError {
  const messages: Record<HandoverStatus, string> = {
    PENDING: "Yêu cầu bàn giao đang chờ xác nhận.",
    CONFIRMED: "Yêu cầu bàn giao đã được xác nhận.",
    EXPIRED: "Mã bàn giao đã hết hạn. Vui lòng liên hệ điều phối viên để tạo yêu cầu mới.",
    LOCKED: "Yêu cầu bàn giao đã bị khóa do nhập sai mã quá 5 lần.",
    CANCELLED: "Yêu cầu bàn giao đã bị hủy."
  };
  return new DeliveryError("STATE_CONFLICT", messages[status], { reason: `HANDOVER_${status}`, status });
}

/** Đánh dấu EXPIRED rồi commit trước khi báo lỗi (hết hạn là sự thật, không rollback). */
async function expireAndThrow(conn: PoolConnection, row: HandoverRow): Promise<never> {
  await conn.query("UPDATE handovers SET status = 'EXPIRED' WHERE id = ? AND status = 'PENDING'", [row.id]);
  throw new CommitAndThrow(notPendingError("EXPIRED"));
}

// ---------------------------------------------------------------- create

export async function createHandover(
  conn: PoolConnection,
  actor: Actor,
  body: CreateHandoverRequest,
  deps: HandoverDeps = {}
): Promise<CreatedHandoverDto> {
  if (actor.role !== "DISPATCHER" && actor.role !== "ADMIN") {
    throw new DeliveryError("FORBIDDEN", "Vai trò hiện tại không được thực hiện thao tác này.");
  }
  // Băm mã trước khi khóa để giữ khóa order ngắn.
  const code = (deps.generateCode ?? generateHandoverCode)();
  const codeHash = await bcrypt.hash(code, CODE_HASH_COST);

  const [incidentRefs] = await conn.query<RowDataPacket[]>("SELECT order_id FROM incidents WHERE id = ?", [
    body.incidentId
  ]);
  if (!incidentRefs[0]) throw new DeliveryError("NOT_FOUND", "Không tìm thấy sự cố.");
  const orderId = incidentRefs[0].order_id as string;

  const now = deps.now?.() ?? new Date();
  const order = await lockOrderWithAssignment(conn, orderId);
  if (Object.hasOwn(FINISHED_LABELS, order.status)) {
    // Thường gặp khi danh sách sự cố trên UI đã cũ: deliver/return đã đóng sự cố trong cùng transaction.
    throw new DeliveryError(
      "STATE_CONFLICT",
      `Đơn hàng ${FINISHED_LABELS[order.status]} nên không cần bàn giao nữa. Vui lòng tải lại danh sách sự cố.`,
      { reason: "ORDER_ALREADY_FINISHED", currentStatus: order.status }
    );
  }
  if (!(HANDOVER_ALLOWED_STATUSES as readonly string[]).includes(order.status) || order.currentDriverId === null) {
    // Phòng thủ: sự cố chỉ mở được sau khi lấy hàng, nên đơn chưa lấy hàng không đi tới đây.
    throw new DeliveryError(
      "STATE_CONFLICT",
      "Đơn hàng chưa được lấy nên không bàn giao được. Dùng chức năng phân công lại tài xế.",
      { reason: "ORDER_NOT_IN_PROGRESS", currentStatus: order.status }
    );
  }
  if (sameId(order.currentDriverId, body.toDriverId)) {
    throw new DeliveryError("STATE_CONFLICT", "Tài xế nhận phải khác tài xế đang giữ đơn.", { reason: "SAME_DRIVER" });
  }
  const toDriverId = await requireActiveDriver(conn, body.toDriverId);

  // Hết hạn trước, rồi mới kiểm tra PENDING còn hiệu lực (docs/03-domain.md).
  await conn.query("UPDATE handovers SET status = 'EXPIRED' WHERE order_id = ? AND status = 'PENDING' AND expires_at <= ?", [
    orderId,
    now
  ]);
  const [pending] = await conn.query<RowDataPacket[]>(
    "SELECT id, to_driver_id, expires_at FROM handovers WHERE order_id = ? AND status = 'PENDING' FOR UPDATE",
    [orderId]
  );
  if (pending.length > 0) {
    throw new DeliveryError(
      "STATE_CONFLICT",
      "Đơn hàng đã có yêu cầu bàn giao đang chờ xác nhận. Hủy yêu cầu đó trước nếu muốn chọn tài xế nhận khác.",
      {
        reason: "HANDOVER_PENDING_EXISTS",
        handoverId: pending[0].id,
        toDriverId: pending[0].to_driver_id,
        expiresAt: new Date(pending[0].expires_at).toISOString()
      }
    );
  }

  const [incidents] = await conn.query<RowDataPacket[]>("SELECT status FROM incidents WHERE id = ? FOR UPDATE", [
    body.incidentId
  ]);
  if (incidents[0]?.status !== "OPEN") {
    throw new DeliveryError(
      "STATE_CONFLICT",
      "Sự cố này đã được xử lý (đã bàn giao xong). Nếu tài xế mới cũng gặp sự cố, tài xế đó cần báo sự cố mới.",
      { reason: "INCIDENT_NOT_OPEN" }
    );
  }

  const id = randomUUID();
  const expiresAt = new Date(now.getTime() + HANDOVER_TTL_MS);
  try {
    await conn.query(
      "INSERT INTO handovers (id, order_id, incident_id, from_driver_id, to_driver_id, created_by, code_hash, " +
        "failed_attempts, status, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'PENDING', ?, ?)",
      [id, orderId, body.incidentId, order.currentDriverId, toDriverId, actor.id, codeHash, expiresAt, now]
    );
  } catch (err) {
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") {
      throw new DeliveryError(
        "STATE_CONFLICT",
        "Đơn hàng đã có yêu cầu bàn giao đang chờ xác nhận. Vui lòng tải lại danh sách bàn giao.",
        { reason: "HANDOVER_PENDING_EXISTS" }
      );
    }
    throw err;
  }

  await bumpOrderAndRecordEvent(conn, {
    orderId,
    expectedVersion: order.version,
    orderStatus: order.status,
    actorId: actor.id,
    eventType: "HANDOVER_REQUESTED",
    publicMessage: "Đơn hàng đang được chuyển cho tài xế khác",
    notes: [`handoverId=${id}`, `incidentId=${body.incidentId}`],
    now
  });

  return {
    handover: {
      id,
      orderId,
      incidentId: body.incidentId,
      fromDriverId: order.currentDriverId,
      toDriverId,
      status: "PENDING",
      expiresAt: expiresAt.toISOString(),
      createdAt: now.toISOString()
    },
    confirmationCode: code
  };
}

// ---------------------------------------------------------------- confirm

export async function confirmHandover(
  conn: PoolConnection,
  actor: Actor,
  handoverId: string,
  body: ConfirmHandoverRequest,
  deps: HandoverDeps = {}
): Promise<HandoverDto> {
  if (actor.role !== "DRIVER") {
    throw new DeliveryError("FORBIDDEN", "Vai trò hiện tại không được thực hiện thao tác này.");
  }
  const orderId = await findHandoverOrderId(conn, handoverId);
  const order = await lockOrderWithAssignment(conn, orderId);
  const row = await lockHandover(conn, handoverId);
  const now = deps.now?.() ?? new Date();

  // Chỉ tài xế nhận mới thấy yêu cầu; người khác nhận 404, không lộ trạng thái.
  if (!sameId(row.to_driver_id, actor.id)) {
    throw new DeliveryError("NOT_FOUND", "Không tìm thấy yêu cầu bàn giao.");
  }
  if (isExpired(row, now)) await expireAndThrow(conn, row);
  if (row.status !== "PENDING") throw notPendingError(row.status);

  // Phòng thủ: mọi luồng đổi người giữ đơn đều đã hủy handover PENDING trong cùng transaction.
  if (
    !(HANDOVER_ALLOWED_STATUSES as readonly string[]).includes(order.status) ||
    !sameId(order.currentDriverId, row.from_driver_id) ||
    order.activeAssignmentId === null
  ) {
    throw new DeliveryError("STATE_CONFLICT", "Đơn hàng đã thay đổi, không thể bàn giao.", {
      reason: "ORDER_STATE_CHANGED",
      currentStatus: order.status
    });
  }

  const match = await bcrypt.compare(body.code, row.code_hash);
  if (!match) {
    const attempts = Number(row.failed_attempts) + 1;
    const locked = attempts >= HANDOVER_MAX_ATTEMPTS;
    await conn.query("UPDATE handovers SET failed_attempts = ?, status = ? WHERE id = ?", [
      attempts,
      locked ? "LOCKED" : "PENDING",
      row.id
    ]);
    if (locked) throw new CommitAndThrow(notPendingError("LOCKED"));
    const remaining = HANDOVER_MAX_ATTEMPTS - attempts;
    throw new CommitAndThrow(
      new DeliveryError("STATE_CONFLICT", `Mã xác nhận không đúng. Còn ${remaining} lần thử.`, {
        reason: "INVALID_CODE",
        remainingAttempts: remaining
      })
    );
  }

  await conn.query("UPDATE assignments SET ended_at = ?, end_reason = 'HANDOVER' WHERE id = ? AND ended_at IS NULL", [
    now,
    order.activeAssignmentId
  ]);
  await conn.query(
    "INSERT INTO assignments (id, order_id, driver_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?, ?)",
    [randomUUID(), orderId, row.to_driver_id, row.created_by, now]
  );
  await conn.query("UPDATE handovers SET status = 'CONFIRMED', confirmed_at = ? WHERE id = ?", [now, row.id]);
  await conn.query("UPDATE incidents SET status = 'RESOLVED', resolved_at = ? WHERE id = ? AND status = 'OPEN'", [
    now,
    row.incident_id
  ]);
  await bumpOrderAndRecordEvent(conn, {
    orderId,
    expectedVersion: order.version,
    orderStatus: order.status,
    actorId: actor.id,
    eventType: "HANDOVER_COMPLETED",
    publicMessage: "Đơn hàng đã được bàn giao cho tài xế khác",
    notes: [`handoverId=${row.id}`],
    currentDriverId: row.to_driver_id,
    now
  });

  return toHandoverDto(row, "CONFIRMED");
}

// ---------------------------------------------------------------- cancel

export async function cancelHandover(
  conn: PoolConnection,
  actor: Actor,
  handoverId: string,
  body: ReasonRequest,
  deps: HandoverDeps = {}
): Promise<HandoverDto> {
  if (actor.role !== "DISPATCHER" && actor.role !== "ADMIN") {
    throw new DeliveryError("FORBIDDEN", "Vai trò hiện tại không được thực hiện thao tác này.");
  }
  const orderId = await findHandoverOrderId(conn, handoverId);
  const order = await lockOrderWithAssignment(conn, orderId);
  const row = await lockHandover(conn, handoverId);
  const now = deps.now?.() ?? new Date();

  if (isExpired(row, now)) await expireAndThrow(conn, row);
  if (row.status !== "PENDING") throw notPendingError(row.status);

  await conn.query("UPDATE handovers SET status = 'CANCELLED' WHERE id = ?", [row.id]);
  await bumpOrderAndRecordEvent(conn, {
    orderId,
    expectedVersion: order.version,
    orderStatus: order.status,
    actorId: actor.id,
    eventType: "HANDOVER_CANCELLED",
    publicMessage: "Yêu cầu chuyển tài xế đã được hủy",
    notes: [`handoverId=${row.id}`, body.reason],
    now
  });
  return toHandoverDto(row, "CANCELLED");
}

// ---------------------------------------------------------------- list

/**
 * GET /handovers. DRIVER chỉ thấy yêu cầu mình là người giao hoặc người nhận; DISPATCHER/ADMIN thấy tất cả.
 * PENDING quá hạn được trả về là EXPIRED (chỉ đọc, không ghi DB).
 */
export async function listHandovers(
  db: Pool | PoolConnection,
  actor: Actor,
  query: PageQuery
): Promise<{ data: HandoverDto[]; meta: { page: number; pageSize: number; total: number } }> {
  const { page, pageSize } = query;
  const isDriver = actor.role === "DRIVER";
  const where = isDriver ? "WHERE from_driver_id = ? OR to_driver_id = ?" : "";
  const params = isDriver ? [actor.id, actor.id] : [];
  const [rows] = await db.query<(HandoverRow & { effective_status: HandoverStatus })[]>(
    `SELECT ${HANDOVER_COLUMNS}, CASE WHEN status = 'PENDING' AND expires_at <= NOW(3) THEN 'EXPIRED' ELSE status END ` +
      `AS effective_status FROM handovers ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize]
  );
  const [[{ total }]] = await db.query<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM handovers ${where}`, params);
  return {
    data: rows.map((r) => toHandoverDto(r, r.effective_status)),
    meta: { page, pageSize, total: Number(total) }
  };
}
