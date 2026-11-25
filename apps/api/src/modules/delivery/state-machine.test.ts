import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DELIVERY_ACTIONS,
  ORDER_STATUSES,
  TERMINAL_STATUSES,
  TRANSITION_RULES,
  USER_ROLES,
  checkReassignTarget,
  currentDriverEffectOf,
  decideTransition,
  isTerminal,
  type DeliveryAction,
  type OrderStatus,
  type UserRole
} from "./state-machine.js";

/** Bảng transition hợp lệ chép trực tiếp từ docs/03-domain.md (trừ CANCELLED của P3). */
const EXPECTED: ReadonlyArray<[DeliveryAction, OrderStatus, OrderStatus, readonly UserRole[]]> = [
  ["assign", "PENDING", "ASSIGNED", ["DISPATCHER", "ADMIN"]],
  ["reassign", "ASSIGNED", "ASSIGNED", ["DISPATCHER", "ADMIN"]],
  ["pickup", "ASSIGNED", "PICKED_UP", ["DRIVER"]],
  ["start-delivery", "PICKED_UP", "IN_TRANSIT", ["DRIVER"]],
  ["deliver", "IN_TRANSIT", "DELIVERED", ["DRIVER"]],
  ["fail-delivery", "IN_TRANSIT", "DELIVERY_FAILED", ["DRIVER"]],
  ["retry-delivery", "DELIVERY_FAILED", "IN_TRANSIT", ["DISPATCHER", "ADMIN"]],
  ["return", "DELIVERY_FAILED", "RETURNED", ["DISPATCHER", "ADMIN"]]
];

describe("QS-08 state machine — transition hợp lệ", () => {
  it.each(EXPECTED)("%s: %s → %s cho role hợp lệ", (action, from, to, roles) => {
    for (const role of roles) {
      const decision = decideTransition(action, from, role);
      expect(decision.ok).toBe(true);
      if (decision.ok) expect(decision.rule.to).toBe(to);
    }
  });

  it("bảng rule có đúng các action trong EXPECTED", () => {
    expect([...DELIVERY_ACTIONS].sort()).toEqual(EXPECTED.map(([a]) => a).sort());
  });
});

describe("QS-08 state machine — toàn bộ action × status × role, gồm T07", () => {
  // Duyệt toàn bộ action × status × role để không bỏ sót đường tắt nào.
  const cases: Array<[DeliveryAction, OrderStatus, UserRole]> = [];
  for (const action of DELIVERY_ACTIONS) {
    for (const status of ORDER_STATUSES) {
      for (const role of USER_ROLES) cases.push([action, status, role]);
    }
  }

  it.each(cases)("%s từ %s bởi %s", (action, status, role) => {
    const rule = TRANSITION_RULES[action];
    const decision = decideTransition(action, status, role);

    if (!rule.roles.includes(role)) {
      // Sai role luôn 403, kể cả khi state cũng sai: không tiết lộ state cho role không liên quan.
      expect(decision).toMatchObject({ ok: false, httpStatus: 403, code: "FORBIDDEN" });
    } else if (status !== rule.from) {
      expect(decision).toMatchObject({
        ok: false,
        httpStatus: 409,
        code: "STATE_CONFLICT",
        details: { action, currentStatus: status, expectedStatus: rule.from }
      });
    } else {
      expect(decision.ok).toBe(true);
    }
  });

  it("pickup rồi giao thẳng (PICKED_UP → DELIVERED) bị 409", () => {
    expect(decideTransition("deliver", "PICKED_UP", "DRIVER")).toMatchObject({
      ok: false,
      httpStatus: 409,
      code: "STATE_CONFLICT"
    });
  });

  it("không reassign sau khi đã lấy hàng (phải dùng handover)", () => {
    for (const status of ["PICKED_UP", "IN_TRANSIT", "DELIVERY_FAILED"] as const) {
      expect(decideTransition("reassign", status, "DISPATCHER")).toMatchObject({ code: "STATE_CONFLICT" });
    }
  });

  it("gọi lại action đã thành công (state đã vượt qua) trả 409", () => {
    expect(decideTransition("pickup", "PICKED_UP", "DRIVER")).toMatchObject({ code: "STATE_CONFLICT" });
    expect(decideTransition("assign", "ASSIGNED", "ADMIN")).toMatchObject({ code: "STATE_CONFLICT" });
  });

  it("SENDER không gọi được action nào của P4", () => {
    for (const action of DELIVERY_ACTIONS) {
      expect(decideTransition(action, TRANSITION_RULES[action].from, "SENDER")).toMatchObject({ code: "FORBIDDEN" });
    }
  });

  it("trạng thái terminal không có lối ra", () => {
    expect([...TERMINAL_STATUSES].sort()).toEqual(["CANCELLED", "DELIVERED", "RETURNED"]);
    for (const status of TERMINAL_STATUSES) {
      expect(isTerminal(status)).toBe(true);
      for (const action of DELIVERY_ACTIONS) {
        for (const role of USER_ROLES) expect(decideTransition(action, status, role).ok).toBe(false);
      }
    }
  });
});

describe("QS-08 state machine — hệ quả assignment theo domain", () => {
  it("driver-action yêu cầu đúng driver được giao; dispatcher-action thì không", () => {
    for (const rule of Object.values(TRANSITION_RULES)) {
      expect(rule.requiresAssignedDriver).toBe(rule.roles.includes("DRIVER"));
    }
  });

  it("assign tạo, reassign thay, deliver/return đóng, các action khác giữ assignment", () => {
    const effects = Object.fromEntries(
      Object.values(TRANSITION_RULES).map((r) => [r.action, r.assignmentEffect])
    );
    expect(effects).toEqual({
      assign: "create",
      reassign: "replace",
      pickup: "keep",
      "start-delivery": "keep",
      deliver: "close",
      "fail-delivery": "keep",
      "retry-delivery": "keep",
      return: "close"
    });
  });

  it("current_driver_id bám theo assignment active (docs/04-data.md)", () => {
    expect(currentDriverEffectOf("create")).toBe("set");
    expect(currentDriverEffectOf("replace")).toBe("set");
    expect(currentDriverEffectOf("close")).toBe("clear");
    expect(currentDriverEffectOf("keep")).toBe("keep");
  });

  it("chỉ action đưa đơn về trạng thái terminal mới đóng assignment và xóa current_driver_id", () => {
    for (const rule of Object.values(TRANSITION_RULES)) {
      expect(rule.assignmentEffect === "close").toBe(isTerminal(rule.to));
      expect(currentDriverEffectOf(rule.assignmentEffect) === "clear").toBe(isTerminal(rule.to));
    }
  });

  it("deliver và return hủy handover PENDING + resolve incident trong cùng transaction", () => {
    expect(TRANSITION_RULES.deliver.closesPendingHandover).toBe(true);
    expect(TRANSITION_RULES.return.closesPendingHandover).toBe(true);
  });

  it("mọi action tới trạng thái terminal đều đóng handover; action khác thì không", () => {
    for (const rule of Object.values(TRANSITION_RULES)) {
      expect(rule.closesPendingHandover).toBe(isTerminal(rule.to));
    }
  });

  it("fail-delivery giữ handover/incident: tài xế vẫn giữ hàng", () => {
    expect(TRANSITION_RULES["fail-delivery"].closesPendingHandover).toBe(false);
    expect(TRANSITION_RULES["fail-delivery"].assignmentEffect).toBe("keep");
  });

  it("mỗi action ghi event với event_type riêng (≤50 ký tự) và message public ≤255", () => {
    const types = Object.values(TRANSITION_RULES).map((r) => r.eventType);
    expect(new Set(types).size).toBe(types.length);
    for (const rule of Object.values(TRANSITION_RULES)) {
      expect(rule.eventType.length).toBeLessThanOrEqual(50); // tracking_events.event_type VARCHAR(50)
      expect(rule.publicMessage.length).toBeGreaterThan(0);
      expect(rule.publicMessage.length).toBeLessThanOrEqual(255); // public_message VARCHAR(255)
    }
  });
});

describe("QS-08 state machine — đồng bộ với contracts/openapi.json", () => {
  const spec = JSON.parse(
    readFileSync(new URL("../../../../../contracts/openapi.json", import.meta.url), "utf8")
  ) as {
    paths: Record<string, Record<string, { "x-roles"?: string[] }>>;
    components: { schemas: Record<string, { properties?: Record<string, { enum?: string[] }> }> };
  };

  it("enum status của Order khớp ORDER_STATUSES", () => {
    expect(spec.components.schemas.Order.properties?.status.enum).toEqual([...ORDER_STATUSES]);
  });

  it("enum role của User khớp USER_ROLES", () => {
    expect(spec.components.schemas.User.properties?.role.enum).toEqual([...USER_ROLES]);
  });

  it.each([...DELIVERY_ACTIONS])("x-roles của POST /orders/{orderId}/%s khớp bảng rule", (action) => {
    const op = spec.paths[`/api/v1/orders/{orderId}/${action}`]?.post;
    expect(op, `thiếu path cho action ${action}`).toBeDefined();
    expect([...(op?.["x-roles"] ?? [])].sort()).toEqual([...TRANSITION_RULES[action].roles].sort());
  });
});

describe("QS-08 reassign — driver mới phải khác driver hiện tại", () => {
  const D1 = "3f1c2b8e-9a4d-4c6e-8f21-7b5d0e9a1c34";
  const D2 = "7a2e4c10-5b3f-4d8a-9c61-2e8f0b7d4a15";

  it("đổi sang driver khác thì hợp lệ", () => {
    expect(checkReassignTarget(D1, D2)).toEqual({ ok: true });
  });

  it("reassign về chính driver đang giữ đơn trả 409 SAME_DRIVER", () => {
    expect(checkReassignTarget(D1, D1)).toEqual({
      ok: false,
      httpStatus: 409,
      code: "STATE_CONFLICT",
      details: { action: "reassign", reason: "SAME_DRIVER" }
    });
  });

  it("cùng UUID khác hoa thường vẫn coi là cùng driver", () => {
    expect(checkReassignTarget(D1, D1.toUpperCase())).toMatchObject({ ok: false, details: { reason: "SAME_DRIVER" } });
  });

  it("đơn không có current driver (lệch bất biến) trả 409 NO_CURRENT_DRIVER", () => {
    expect(checkReassignTarget(null, D2)).toMatchObject({
      ok: false,
      httpStatus: 409,
      code: "STATE_CONFLICT",
      details: { reason: "NO_CURRENT_DRIVER" }
    });
  });
});
