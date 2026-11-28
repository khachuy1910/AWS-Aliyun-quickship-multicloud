/**
 * QS-08 (P4) — State machine giao hàng, phần thuần (không DB, không HTTP).
 *
 * Nguồn sự thật: docs/03-domain.md (bảng transition) và contracts/openapi.json (x-roles).
 * Module này chỉ quyết định "action X từ trạng thái Y bởi role Z có hợp lệ không, và hệ quả là gì".
 * Phần cần DB (lock order → assignment, kiểm tra driver được giao, proof thuộc đơn, version, event,
 * idempotency) sẽ nằm ở service layer sau khi helper của P3 (QS-02/QS-05) sẵn sàng.
 *
 * CANCELLED không nằm ở đây: cancelOrder thuộc module orders của P3.
 */

export const ORDER_STATUSES = [
  "PENDING",
  "ASSIGNED",
  "PICKED_UP",
  "IN_TRANSIT",
  "DELIVERED",
  "DELIVERY_FAILED",
  "RETURNED",
  "CANCELLED"
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const USER_ROLES = ["SENDER", "DRIVER", "DISPATCHER", "ADMIN"] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** Trạng thái kết thúc: không action nào của P4 được đi tiếp. */
export const TERMINAL_STATUSES: readonly OrderStatus[] = ["DELIVERED", "CANCELLED", "RETURNED"];

/** Tên action trùng hậu tố path `/api/v1/orders/{orderId}/<action>` trong OpenAPI. */
export const DELIVERY_ACTIONS = [
  "assign",
  "reassign",
  "pickup",
  "start-delivery",
  "deliver",
  "fail-delivery",
  "retry-delivery",
  "return"
] as const;
export type DeliveryAction = (typeof DELIVERY_ACTIONS)[number];

/**
 * Tác động lên bảng assignments, áp dụng trong cùng transaction với cập nhật order:
 * - create:  tạo assignment active mới
 * - replace: đóng assignment active hiện tại, tạo assignment mới cho driver khác
 * - close:   đóng assignment active (ended_at, end_reason)
 * - keep:    không đổi assignment
 */
export type AssignmentEffect = "create" | "replace" | "close" | "keep";

/**
 * Tác động lên orders.current_driver_id. Theo docs/04-data.md, cột này là cache của assignment
 * active, nên phải luôn bám theo AssignmentEffect (bất biến "assignment/current_driver nhất quán"):
 * - set:   gán driver của assignment mới (create, replace)
 * - clear: về NULL vì không còn assignment active (close)
 * - keep:  giữ nguyên (keep)
 */
export type CurrentDriverEffect = "set" | "clear" | "keep";

/** Ánh xạ duy nhất AssignmentEffect → CurrentDriverEffect; service layer dùng hàm này, không tự suy. */
export function currentDriverEffectOf(effect: AssignmentEffect): CurrentDriverEffect {
  switch (effect) {
    case "create":
    case "replace":
      return "set";
    case "close":
      return "clear";
    case "keep":
      return "keep";
  }
}

/**
 * Tên event_type ĐỀ XUẤT — chưa được chuẩn hóa trong docs (chỉ có HANDOVER_COMPLETED).
 * Phải chốt với P3 (sở hữu tracking_events) và P1 (hiển thị timeline) trước khi ghi DB.
 */
export type DeliveryEventType =
  | "ORDER_ASSIGNED"
  | "ORDER_REASSIGNED"
  | "ORDER_PICKED_UP"
  | "DELIVERY_STARTED"
  | "ORDER_DELIVERED"
  | "DELIVERY_FAILED"
  | "DELIVERY_RETRIED"
  | "ORDER_RETURNED";

export interface TransitionRule {
  readonly action: DeliveryAction;
  readonly from: OrderStatus;
  readonly to: OrderStatus;
  /** Role được gọi endpoint (khớp x-roles OpenAPI). Sai role → 403 FORBIDDEN. */
  readonly roles: readonly UserRole[];
  /** true: actor phải là driver của assignment active; không phải → 404 NOT_FOUND (service layer). */
  readonly requiresAssignedDriver: boolean;
  readonly assignmentEffect: AssignmentEffect;
  /**
   * true: cùng transaction phải hủy handover PENDING (status CANCELLED) và resolve incident OPEN
   * của đơn, khóa theo thứ tự order → handover/assignment (docs/03-domain.md, "Race khi có bàn giao
   * đang chờ"). Áp dụng cho mọi action đưa đơn về trạng thái terminal.
   */
  readonly closesPendingHandover: boolean;
  readonly eventType: DeliveryEventType;
  /** Thông điệp public cho timeline: không PII, không actor, không ghi chú nội bộ. */
  readonly publicMessage: string;
}

const DISPATCH_ROLES: readonly UserRole[] = ["DISPATCHER", "ADMIN"];
const DRIVER_ROLES: readonly UserRole[] = ["DRIVER"];

/**
 * Bảng transition — một dòng cho mỗi action, chép từ docs/03-domain.md.
 * Mỗi action có đúng một trạng thái nguồn hợp lệ.
 */
export const TRANSITION_RULES: Readonly<Record<DeliveryAction, TransitionRule>> = {
  assign: {
    action: "assign",
    from: "PENDING",
    to: "ASSIGNED",
    roles: DISPATCH_ROLES,
    requiresAssignedDriver: false,
    assignmentEffect: "create",
    closesPendingHandover: false,
    eventType: "ORDER_ASSIGNED",
    publicMessage: "Đơn hàng đã được phân công tài xế"
  },
  // Đổi driver trước khi lấy hàng. Sau PICKED_UP phải dùng handover (QS-11), không reassign.
  reassign: {
    action: "reassign",
    from: "ASSIGNED",
    to: "ASSIGNED",
    roles: DISPATCH_ROLES,
    requiresAssignedDriver: false,
    assignmentEffect: "replace",
    closesPendingHandover: false,
    eventType: "ORDER_REASSIGNED",
    publicMessage: "Đơn hàng đã được phân công lại tài xế"
  },
  pickup: {
    action: "pickup",
    from: "ASSIGNED",
    to: "PICKED_UP",
    roles: DRIVER_ROLES,
    requiresAssignedDriver: true,
    assignmentEffect: "keep",
    closesPendingHandover: false,
    eventType: "ORDER_PICKED_UP",
    publicMessage: "Tài xế đã lấy hàng"
  },
  "start-delivery": {
    action: "start-delivery",
    from: "PICKED_UP",
    to: "IN_TRANSIT",
    roles: DRIVER_ROLES,
    requiresAssignedDriver: true,
    assignmentEffect: "keep",
    closesPendingHandover: false,
    eventType: "DELIVERY_STARTED",
    publicMessage: "Đơn hàng đang được giao"
  },
  // Service layer còn phải: proof tồn tại, cùng order, đã upload.
  deliver: {
    action: "deliver",
    from: "IN_TRANSIT",
    to: "DELIVERED",
    roles: DRIVER_ROLES,
    requiresAssignedDriver: true,
    assignmentEffect: "close",
    closesPendingHandover: true,
    eventType: "ORDER_DELIVERED",
    publicMessage: "Giao hàng thành công"
  },
  // Assignment vẫn active: tài xế còn giữ hàng.
  "fail-delivery": {
    action: "fail-delivery",
    from: "IN_TRANSIT",
    to: "DELIVERY_FAILED",
    roles: DRIVER_ROLES,
    requiresAssignedDriver: true,
    assignmentEffect: "keep",
    closesPendingHandover: false,
    eventType: "DELIVERY_FAILED",
    publicMessage: "Giao hàng không thành công"
  },
  // Giao lại không cần lấy hàng lần hai: quay về IN_TRANSIT với cùng tài xế.
  "retry-delivery": {
    action: "retry-delivery",
    from: "DELIVERY_FAILED",
    to: "IN_TRANSIT",
    roles: DISPATCH_ROLES,
    requiresAssignedDriver: false,
    assignmentEffect: "keep",
    closesPendingHandover: false,
    eventType: "DELIVERY_RETRIED",
    publicMessage: "Đơn hàng được giao lại"
  },
  return: {
    action: "return",
    from: "DELIVERY_FAILED",
    to: "RETURNED",
    roles: DISPATCH_ROLES,
    requiresAssignedDriver: false,
    assignmentEffect: "close",
    closesPendingHandover: true,
    eventType: "ORDER_RETURNED",
    publicMessage: "Đơn hàng đã được hoàn trả"
  }
};

export type TransitionDecision =
  | { readonly ok: true; readonly rule: TransitionRule }
  | {
      readonly ok: false;
      readonly httpStatus: 403 | 409;
      readonly code: "FORBIDDEN" | "STATE_CONFLICT";
      readonly details: {
        readonly action: DeliveryAction;
        readonly currentStatus?: OrderStatus;
        readonly expectedStatus?: OrderStatus;
      };
    };

/**
 * Quyết định một action có được thực hiện không.
 *
 * Thứ tự kiểm tra theo docs/05-api-integration.md:
 *  1. Sai role của endpoint → 403 FORBIDDEN (kiểm tra được trước khi đọc DB).
 *  2. Trạng thái hiện tại không phải trạng thái nguồn → 409 STATE_CONFLICT.
 * Ownership (đơn không thuộc driver → 404) không xử lý ở đây: service layer phải kiểm tra
 * TRƯỚC bước 2 trong transaction, để driver lạ không biết được trạng thái đơn.
 *
 * Gọi lại cùng request sau khi đã chuyển trạng thái phải được idempotency helper (P3) trả replay
 * trước khi tới đây; tới đây thì trạng thái đã vượt qua → 409 đúng như domain quy định.
 */
export function decideTransition(
  action: DeliveryAction,
  currentStatus: OrderStatus,
  actorRole: UserRole
): TransitionDecision {
  const rule = TRANSITION_RULES[action];

  if (!rule.roles.includes(actorRole)) {
    return { ok: false, httpStatus: 403, code: "FORBIDDEN", details: { action } };
  }

  if (currentStatus !== rule.from) {
    return {
      ok: false,
      httpStatus: 409,
      code: "STATE_CONFLICT",
      details: { action, currentStatus, expectedStatus: rule.from }
    };
  }

  return { ok: true, rule };
}

/** Kiểm tra role có được gọi endpoint không, dùng ở middleware trước khi mở transaction. */
export function isRoleAllowed(action: DeliveryAction, actorRole: UserRole): boolean {
  return TRANSITION_RULES[action].roles.includes(actorRole);
}

export function isTerminal(status: OrderStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

export type ReassignTargetDecision =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly httpStatus: 409;
      readonly code: "STATE_CONFLICT";
      readonly details: { readonly action: "reassign"; readonly reason: "SAME_DRIVER" | "NO_CURRENT_DRIVER" };
    };

/**
 * Reassign là "đổi driver" (docs/03-domain.md): driver mới phải khác driver đang giữ assignment active.
 * Gọi trong transaction sau decideTransition("reassign", ...) và sau khi đã khóa order, dùng
 * current_driver_id vừa đọc. Đơn ASSIGNED mà không có driver là dữ liệu lệch bất biến → 409, không sửa.
 * Việc driver mới có tồn tại, đúng role DRIVER và active hay không do service layer kiểm tra (cần DB).
 */
export function checkReassignTarget(
  currentDriverId: string | null,
  newDriverId: string
): ReassignTargetDecision {
  if (currentDriverId === null) {
    return {
      ok: false,
      httpStatus: 409,
      code: "STATE_CONFLICT",
      details: { action: "reassign", reason: "NO_CURRENT_DRIVER" }
    };
  }
  // UUID so sánh không phân biệt hoa thường: cùng một ID có thể đến từ DB (thường) và client (HOA).
  if (currentDriverId.toLowerCase() === newDriverId.toLowerCase()) {
    return {
      ok: false,
      httpStatus: 409,
      code: "STATE_CONFLICT",
      details: { action: "reassign", reason: "SAME_DRIVER" }
    };
  }
  return { ok: true };
}
