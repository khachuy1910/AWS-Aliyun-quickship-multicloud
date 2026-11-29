/**
 * P4 — Log nghiệp vụ: chỉ field trong danh sách cho phép, đúng mức log, không lộ mã/lý do.
 */
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../../common/errors.js";
import { logBusinessEvent, summarizeError, summarizeResult } from "./business-log.js";
import { DeliveryError } from "./delivery-error.js";

const ORDER_ID = randomUUID();
const HANDOVER_ID = randomUUID();
const INCIDENT_ID = randomUUID();

describe("summarizeResult", () => {
  it("Order → orderId + status, không lấy PII", () => {
    const summary = summarizeResult({
      id: ORDER_ID,
      trackingCode: "x".repeat(22),
      status: "ASSIGNED",
      recipientPhone: "0912345678",
      deliveryAddress: "Số 7 ngõ 12"
    });
    expect(summary).toEqual({ orderId: ORDER_ID, status: "ASSIGNED" });
  });

  it("Incident → incidentId, orderId, status; không lấy reason", () => {
    expect(
      summarizeResult({ id: INCIDENT_ID, orderId: ORDER_ID, reportedBy: "d", reason: "Gọi 0912345678", status: "OPEN" })
    ).toEqual({ incidentId: INCIDENT_ID, orderId: ORDER_ID, status: "OPEN" });
  });

  it("CreatedHandover → id của handover; không lấy confirmationCode", () => {
    const summary = summarizeResult({
      handover: { id: HANDOVER_ID, orderId: ORDER_ID, incidentId: INCIDENT_ID, fromDriverId: "a", toDriverId: "b", status: "PENDING" },
      confirmationCode: "123456"
    });
    expect(summary).toEqual({ handoverId: HANDOVER_ID, orderId: ORDER_ID, incidentId: INCIDENT_ID, status: "PENDING" });
    expect(JSON.stringify(summary)).not.toContain("123456");
  });

  it("dữ liệu lạ → rỗng", () => {
    expect(summarizeResult(null)).toEqual({});
    expect(summarizeResult({ foo: 1 })).toEqual({});
  });
});

describe("summarizeError", () => {
  it("DeliveryError 409: chỉ giữ reason và remainingAttempts", () => {
    const err = new DeliveryError("STATE_CONFLICT", "Mã xác nhận không đúng. Còn 3 lần thử.", {
      reason: "INVALID_CODE",
      remainingAttempts: 3,
      code: "123456",
      note: "Gọi 0912345678"
    });
    expect(summarizeError(err)).toEqual({
      outcome: "rejected",
      httpStatus: 409,
      code: "STATE_CONFLICT",
      reason: "INVALID_CODE",
      remainingAttempts: 3
    });
  });

  it("AppError 400 → rejected; lỗi lạ → error 500", () => {
    expect(summarizeError(AppError.badRequest("x", { body: ["y"] }))).toEqual({
      outcome: "rejected",
      httpStatus: 400,
      code: "VALIDATION_ERROR"
    });
    expect(summarizeError(new Error("ER_LOCK_DEADLOCK: ..."))).toEqual({
      outcome: "error",
      httpStatus: 500,
      code: "INTERNAL_ERROR"
    });
  });
});

describe("logBusinessEvent", () => {
  afterEach(() => vi.restoreAllMocks());
  const base = { event: "handover.confirm", actorId: "a", actorRole: "DRIVER", durationMs: 5, handoverId: HANDOVER_ID };

  it.each([
    ["ok", "log", "info"],
    ["replay", "log", "info"],
    ["rejected", "warn", "warn"],
    ["error", "error", "error"]
  ] as const)("outcome %s → console.%s, level %s, một dòng JSON", (outcome, method, level) => {
    const spy = vi.spyOn(console, method).mockImplementation(() => undefined);
    logBusinessEvent({ ...base, outcome });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(spy.mock.calls[0][0] as string)).toMatchObject({
      level,
      service: "api",
      module: "p4",
      event: "handover.confirm",
      outcome,
      handoverId: HANDOVER_ID
    });
  });
});
