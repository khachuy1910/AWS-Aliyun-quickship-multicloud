/**
 * QS-08 (P4) — Service áp dụng một thao tác phân công/giao hàng lên DB.
 *
 * Hàm nhận `conn` ĐÃ mở transaction và KHÔNG tự begin/commit/rollback: việc mở transaction,
 * idempotency (lưu response trong cùng transaction) và gắn route do helper của P3 (QS-02/QS-05)
 * đảm nhận. Nhờ vậy service dùng được với bất kỳ cách mở transaction nào P3 chọn.
 *
 * Thứ tự khóa cố định cho mọi luồng của P4 (tránh deadlock, docs/03-domain.md):
 *   orders → assignments → users (FOR SHARE) → delivery_proofs (FOR SHARE) → handovers → incidents
 * QS-11 (confirm handover) phải khóa theo đúng thứ tự này.
 *
 * Thứ tự kiểm tra (docs/05-api-integration.md): sai role → 403; đơn không tồn tại hoặc driver
 * không được giao → 404 (không tiết lộ trạng thái); sai trạng thái → 409.
 */
import { randomUUID } from "node:crypto";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { DeliveryError } from "./delivery-error.js";
import { bumpOrderAndRecordEvent } from "./order-events.js";
import { ORDER_COLUMNS, toOrderDto, type OrderDto, type OrderRow } from "./order-dto.js";
import type { AssignRequest, DeliverRequest, ReasonRequest } from "./schemas.js";
import {
  TRANSITION_RULES,
  checkReassignTarget,
  currentDriverEffectOf,
  decideTransition,
  isRoleAllowed,
  type DeliveryAction,
  type UserRole
} from "./state-machine.js";

export interface Actor {
  readonly id: string;
  readonly role: UserRole;
}

/** Body đã được validate bằng Zod ở route (schemas.ts) trước khi tới service. */
export type DeliveryActionInput =
  | { readonly action: "assign" | "reassign"; readonly body: AssignRequest }
  | { readonly action: "pickup" | "start-delivery"; readonly body?: undefined }
  | { readonly action: "deliver"; readonly body: DeliverRequest }
  | { readonly action: "fail-delivery" | "retry-delivery" | "return"; readonly body: ReasonRequest };

/** Cho phép test cố định thời gian/ID; production dùng mặc định. */
export interface DeliveryDeps {
  readonly now?: () => Date;
  readonly newId?: () => string;
}

/** Lý do đóng assignment, ghi vào assignments.end_reason (VARCHAR(100)). */
const END_REASON: Partial<Record<DeliveryAction, string>> = {
  reassign: "REASSIGNED",
  deliver: "DELIVERED",
  return: "RETURNED"
};

interface AssignmentRow extends RowDataPacket {
  id: string;
  driver_id: string;
}

const sameId = (a: string | null | undefined, b: string | null | undefined): boolean =>
  a != null && b != null && a.toLowerCase() === b.toLowerCase();

export async function applyDeliveryAction(
  conn: PoolConnection,
  actor: Actor,
  orderId: string,
  input: DeliveryActionInput,
  deps: DeliveryDeps = {}
): Promise<OrderDto> {
  const now = deps.now?.() ?? new Date();
  const newId = deps.newId ?? randomUUID;
  const { action } = input;
  const rule = TRANSITION_RULES[action];

  // 1. Sai role của endpoint: trả 403 trước khi đọc DB.
  if (!isRoleAllowed(action, actor.role)) {
    throw new DeliveryError("FORBIDDEN", "Vai trò hiện tại không được thực hiện thao tác này.", { action });
  }

  // 2. Khóa order, rồi assignment active.
  const [orderRows] = await conn.query<(OrderRow & RowDataPacket)[]>(
    `SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ? FOR UPDATE`,
    [orderId]
  );
  const order = orderRows[0];
  if (!order) throw new DeliveryError("NOT_FOUND", "Không tìm thấy đơn hàng.");

  const [assignmentRows] = await conn.query<AssignmentRow[]>(
    "SELECT id, driver_id FROM assignments WHERE order_id = ? AND ended_at IS NULL FOR UPDATE",
    [orderId]
  );
  const active = assignmentRows[0] ?? null;

  // Bất biến docs/04-data.md: current_driver_id là cache của assignment active.
  const consistent = active === null ? order.current_driver_id === null : sameId(active.driver_id, order.current_driver_id);
  if (!consistent) {
    throw new DeliveryError("INTERNAL_ERROR", "Dữ liệu phân công không nhất quán.", {
      reason: "ASSIGNMENT_INVARIANT_VIOLATION"
    });
  }

  // 3. Ownership: driver không được giao → 404, kiểm tra TRƯỚC trạng thái để không lộ trạng thái đơn.
  if (rule.requiresAssignedDriver && !sameId(active?.driver_id, actor.id)) {
    throw new DeliveryError("NOT_FOUND", "Không tìm thấy đơn hàng.");
  }

  // 4. Trạng thái.
  const decision = decideTransition(action, order.status, actor.role);
  if (!decision.ok) {
    throw new DeliveryError(decision.code, "Trạng thái đơn hàng không cho phép thao tác này.", decision.details);
  }

  // 5. Kiểm tra theo từng action.
  let targetDriverId: string | null = null;
  const notes: string[] = [];

  switch (input.action) {
    case "assign":
      targetDriverId = await requireActiveDriver(conn, input.body.driverId);
      break;
    case "reassign": {
      const target = checkReassignTarget(order.current_driver_id, input.body.driverId);
      if (!target.ok) {
        throw new DeliveryError(target.code, "Tài xế mới phải khác tài xế đang được giao.", target.details);
      }
      targetDriverId = await requireActiveDriver(conn, input.body.driverId);
      break;
    }
    case "deliver":
      await requireProofOfOrder(conn, input.body.proofId, orderId);
      notes.push(`proofId=${input.body.proofId}`);
      break;
    case "retry-delivery":
      // Giao lại giữ nguyên tài xế. Tài xế đã bị vô hiệu thì đơn sẽ kẹt ở IN_TRANSIT: không ai thao tác được,
      // không báo sự cố được nên cũng không bàn giao được. Chặn lại để đơn giữ DELIVERY_FAILED (vẫn hoàn hàng được).
      if (order.current_driver_id === null || !(await isActiveDriver(conn, order.current_driver_id))) {
        throw new DeliveryError(
          "STATE_CONFLICT",
          "Tài xế đang giữ đơn không còn hoạt động nên không giao lại được. Hãy xác nhận hoàn hàng hoặc kích hoạt lại tài khoản tài xế.",
          { reason: "DRIVER_NOT_AVAILABLE" }
        );
      }
      notes.push(input.body.reason);
      break;
    case "fail-delivery":
    case "return":
      // Lý do có thể chứa thông tin cá nhân: chỉ ghi internal_note, không đưa vào public_message.
      notes.push(input.body.reason);
      break;
    case "pickup":
    case "start-delivery":
      break;
  }

  // 6. Assignment: đóng trước rồi mới tạo, vì unique one_active_assignment.
  if ((rule.assignmentEffect === "replace" || rule.assignmentEffect === "close") && active) {
    await conn.query("UPDATE assignments SET ended_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL", [
      now,
      END_REASON[action] ?? action.toUpperCase(),
      active.id
    ]);
  }
  if (rule.assignmentEffect === "create" || rule.assignmentEffect === "replace") {
    await insertAssignment(conn, newId(), orderId, targetDriverId as string, actor.id, now);
  }

  const driverEffect = currentDriverEffectOf(rule.assignmentEffect);
  const newCurrentDriverId =
    driverEffect === "set" ? targetDriverId : driverEffect === "clear" ? null : order.current_driver_id;

  // 7. Kết thúc đơn khi còn handover PENDING: hủy handover + resolve incident cùng transaction.
  if (rule.closesPendingHandover) {
    const closed = await closePendingHandover(conn, orderId, now);
    if (closed.handovers > 0 || closed.incidents > 0) {
      notes.push(`Đóng ${closed.handovers} handover PENDING, resolve ${closed.incidents} incident OPEN`);
    }
  }

  // 8. Cập nhật order (status, người giữ đơn, tăng version) và ghi event: dùng chung với QS-11.
  await bumpOrderAndRecordEvent(conn, {
    orderId,
    expectedVersion: Number(order.version),
    orderStatus: rule.to,
    actorId: actor.id,
    eventType: rule.eventType,
    publicMessage: rule.publicMessage,
    notes,
    now,
    currentDriverId: newCurrentDriverId,
    eventId: newId()
  });

  return toOrderDto({
    ...order,
    status: rule.to,
    current_driver_id: newCurrentDriverId,
    version: Number(order.version) + 1,
    updated_at: now
  });
}

/** Giữ export cũ cho code/test đang import từ đây; định nghĩa nằm ở order-events.ts. */
export { toInternalNote } from "./order-events.js";

/** Driver tồn tại, đúng role DRIVER và active; khóa FOR SHARE để không bị vô hiệu giữa chừng. */
async function isActiveDriver(conn: PoolConnection, driverId: string): Promise<boolean> {
  const [rows] = await conn.query<RowDataPacket[]>(
    "SELECT id FROM users WHERE id = ? AND role = 'DRIVER' AND is_active = TRUE FOR SHARE",
    [driverId]
  );
  return rows.length > 0;
}

/** Driver phải tồn tại, đúng role DRIVER và active; khóa FOR SHARE để không bị vô hiệu giữa chừng. */
export async function requireActiveDriver(conn: PoolConnection, driverId: string): Promise<string> {
  const [rows] = await conn.query<RowDataPacket[]>(
    "SELECT id FROM users WHERE id = ? AND role = 'DRIVER' AND is_active = TRUE FOR SHARE",
    [driverId]
  );
  if (!rows[0]) {
    throw new DeliveryError("STATE_CONFLICT", "Tài xế không tồn tại hoặc không còn hoạt động.", {
      reason: "DRIVER_NOT_AVAILABLE"
    });
  }
  return rows[0].id as string;
}

/**
 * Proof phải tồn tại và thuộc đúng đơn (T08). Không phân biệt "không tồn tại" và "thuộc đơn khác"
 * để không tiết lộ proof của đơn khác. Dòng delivery_proofs chỉ được tạo khi upload thành công.
 */
async function requireProofOfOrder(conn: PoolConnection, proofId: string, orderId: string): Promise<void> {
  const [rows] = await conn.query<RowDataPacket[]>(
    "SELECT id FROM delivery_proofs WHERE id = ? AND order_id = ? FOR SHARE",
    [proofId, orderId]
  );
  if (!rows[0]) {
    throw new DeliveryError("STATE_CONFLICT", "Ảnh bằng chứng không hợp lệ cho đơn hàng này.", {
      reason: "PROOF_NOT_FOR_ORDER"
    });
  }
}

async function insertAssignment(
  conn: PoolConnection,
  id: string,
  orderId: string,
  driverId: string,
  assignedBy: string,
  now: Date
): Promise<void> {
  try {
    await conn.query(
      "INSERT INTO assignments (id, order_id, driver_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?, ?)",
      [id, orderId, driverId, assignedBy, now]
    );
  } catch (err) {
    // Lưới an toàn ở DB (unique one_active_assignment) nếu có luồng khác bỏ qua khóa order.
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") {
      throw new DeliveryError("STATE_CONFLICT", "Đơn hàng đã có tài xế được giao.", {
        reason: "ACTIVE_ASSIGNMENT_EXISTS"
      });
    }
    throw err;
  }
}

/**
 * Hủy handover PENDING của đơn (EXPIRED nếu đã quá hạn, ngược lại CANCELLED) và resolve incident OPEN.
 * Xử lý hết hạn trước theo docs/03-domain.md.
 */
async function closePendingHandover(
  conn: PoolConnection,
  orderId: string,
  now: Date
): Promise<{ handovers: number; incidents: number }> {
  const [pending] = await conn.query<RowDataPacket[]>(
    "SELECT id FROM handovers WHERE order_id = ? AND status = 'PENDING' FOR UPDATE",
    [orderId]
  );
  if (pending.length > 0) {
    await conn.query(
      "UPDATE handovers SET status = CASE WHEN expires_at <= ? THEN 'EXPIRED' ELSE 'CANCELLED' END " +
        "WHERE order_id = ? AND status = 'PENDING'",
      [now, orderId]
    );
  }
  const [incidents] = await conn.query<ResultSetHeader>(
    "UPDATE incidents SET status = 'RESOLVED', resolved_at = ? WHERE order_id = ? AND status = 'OPEN'",
    [now, orderId]
  );
  return { handovers: pending.length, incidents: incidents.affectedRows };
}
