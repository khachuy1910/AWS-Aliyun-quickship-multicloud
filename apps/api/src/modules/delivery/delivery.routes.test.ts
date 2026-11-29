/**
 * QS-08 (P4) — Unit test lớp HTTP, không cần DB.
 * Chứng minh route đã được mount (401 thay vì 404) và lỗi được chuyển đúng envelope/status.
 */
import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createApiApp } from "../../app.js";
import { AppError } from "../../common/errors.js";
import { idempotencyHashes } from "../../common/idempotent-transaction.js";
import { DeliveryError } from "./delivery-error.js";
import { parseOrBadRequest, toAppError } from "./http.js";
import { DELIVERY_ACTIONS } from "./state-machine.js";

const app = createApiApp({ checkDbReady: async () => true });

describe("route QS-08 đã được mount", () => {
  it.each(DELIVERY_ACTIONS)("POST /api/v1/orders/{id}/%s không có token → 401 envelope, không phải 404", async (action) => {
    const res = await request(app).post(`/api/v1/orders/${randomUUID()}/${action}`).send({});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(res.body.error.requestId).toBe(res.headers["x-request-id"]);
  });

  it("GET /api/v1/drivers không có token → 401", async () => {
    const res = await request(app).get("/api/v1/drivers");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("action không có trong contract vẫn là 404 route", async () => {
    const res = await request(app).post(`/api/v1/orders/${randomUUID()}/teleport`).send({});
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });
});

describe("parseOrBadRequest (zod v4 → 400 VALIDATION_ERROR)", () => {
  const schema = z.strictObject({ driverId: z.uuid() });

  it("trả dữ liệu khi hợp lệ", () => {
    const id = randomUUID();
    expect(parseOrBadRequest(schema, { driverId: id })).toEqual({ driverId: id });
  });

  it("field sai và field lạ → AppError 400 có details theo field", () => {
    let caught: unknown;
    try {
      parseOrBadRequest(schema, { driverId: "x", extra: 1 });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(AppError);
    const err = caught as AppError;
    expect(err.status).toBe(400);
    expect(err.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(err.details ?? {})).toEqual(expect.arrayContaining(["driverId", "body"]));
  });

  it("body vắng mặt với schema bắt buộc → 400", () => {
    expect(() => parseOrBadRequest(schema, undefined)).toThrow(AppError);
  });
});

describe("toAppError (DeliveryError → AppError)", () => {
  it.each([
    ["FORBIDDEN", 403],
    ["NOT_FOUND", 404],
    ["STATE_CONFLICT", 409]
  ] as const)("%s giữ code, status và details", (code, status) => {
    const mapped = toAppError(new DeliveryError(code, "msg", { reason: "SAME_DRIVER" })) as AppError;
    expect(mapped).toBeInstanceOf(AppError);
    expect(mapped.code).toBe(code);
    expect(mapped.status).toBe(status);
    expect(mapped.details).toEqual({ reason: "SAME_DRIVER" });
  });

  it("INTERNAL_ERROR không lộ details ra client", () => {
    const mapped = toAppError(
      new DeliveryError("INTERNAL_ERROR", "x", { reason: "ASSIGNMENT_INVARIANT_VIOLATION" }),
      "req-1"
    ) as AppError;
    expect(mapped.status).toBe(500);
    expect(mapped.details).toBeUndefined();
  });

  it("lỗi khác giữ nguyên", () => {
    const err = new Error("boom");
    expect(toAppError(err)).toBe(err);
  });
});

describe("idempotencyHashes", () => {
  it("scope tách theo actor/path/key; request hash không phụ thuộc thứ tự key", () => {
    const base = { actorId: "a", method: "post", path: "/api/v1/orders/1/assign", key: "k", body: { b: 1, a: 2 } };
    const h = idempotencyHashes(base);
    expect(idempotencyHashes({ ...base, body: { a: 2, b: 1 } })).toEqual(h);
    expect(idempotencyHashes({ ...base, actorId: "b" }).scopeHash).not.toBe(h.scopeHash);
    expect(idempotencyHashes({ ...base, path: "/api/v1/orders/2/assign" }).scopeHash).not.toBe(h.scopeHash);
    expect(idempotencyHashes({ ...base, body: { a: 3, b: 1 } }).requestHash).not.toBe(h.requestHash);
    expect(idempotencyHashes({ ...base, body: undefined }).requestHash).toBe(idempotencyHashes({ ...base, body: {} }).requestHash);
  });
});
