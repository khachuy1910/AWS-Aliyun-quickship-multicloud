/**
 * QS-11 (P4) — Unit test không cần DB: mã hóa response, mã một lần, schema, route đã mount.
 */
import { randomBytes, randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApiApp } from "../../app.js";
import { AppError } from "../../common/errors.js";
import { decodeEncryptionKey, decryptJson, encryptJson, isEncryptedWrapper } from "../../common/response-crypto.js";
import { ConfirmHandoverRequestSchema, CreateHandoverRequestSchema } from "./handovers.schemas.js";
import { generateHandoverCode } from "./handovers.service.js";

describe("response-crypto (AES-256-GCM)", () => {
  const key = randomBytes(32);
  const value = { data: { handover: { id: randomUUID() }, confirmationCode: "012345" } };

  it("mã hóa rồi giải mã ra đúng giá trị; ciphertext không chứa mã", () => {
    const wrapper = encryptJson(value, key, "scope-a");
    expect(isEncryptedWrapper(wrapper)).toBe(true);
    expect(JSON.stringify(wrapper)).not.toContain("012345");
    expect(decryptJson(wrapper, key, "scope-a")).toEqual(value);
  });

  it("IV ngẫu nhiên: hai lần mã hóa cho ciphertext khác nhau", () => {
    expect(encryptJson(value, key, "s").ct).not.toBe(encryptJson(value, key, "s").ct);
  });

  it("sai AAD, sai khóa hoặc dữ liệu bị sửa → ném lỗi", () => {
    const wrapper = encryptJson(value, key, "scope-a");
    expect(() => decryptJson(wrapper, key, "scope-b")).toThrow();
    expect(() => decryptJson(wrapper, randomBytes(32), "scope-a")).toThrow();
    const ct = Buffer.from(wrapper.ct, "base64");
    ct[0] ^= 0xff;
    expect(() => decryptJson({ ...wrapper, ct: ct.toString("base64") }, key, "scope-a")).toThrow();
  });

  it("khóa thiếu hoặc không đủ 32 bytes → AppError 500", () => {
    for (const raw of [undefined, "", Buffer.alloc(16).toString("base64"), "not-base64!!"]) {
      expect(() => decodeEncryptionKey(raw)).toThrow(AppError);
    }
    expect(decodeEncryptionKey(randomBytes(32).toString("base64"))).toHaveLength(32);
  });

  it("body thường không bị nhận nhầm là wrapper", () => {
    expect(isEncryptedWrapper({ data: { status: "OK" } })).toBe(false);
    expect(isEncryptedWrapper(null)).toBe(false);
  });
});

describe("mã bàn giao", () => {
  it("luôn đủ 6 chữ số, có số 0 ở đầu", () => {
    const codes = Array.from({ length: 2000 }, generateHandoverCode);
    expect(codes.every((c) => /^[0-9]{6}$/.test(c))).toBe(true);
    expect(new Set(codes).size).toBeGreaterThan(1900);
  });
});

describe("schema handover theo OpenAPI", () => {
  it("CreateHandoverRequest strict, UUID", () => {
    expect(CreateHandoverRequestSchema.safeParse({ incidentId: randomUUID(), toDriverId: randomUUID() }).success).toBe(true);
    expect(CreateHandoverRequestSchema.safeParse({ incidentId: "x", toDriverId: randomUUID() }).success).toBe(false);
    expect(
      CreateHandoverRequestSchema.safeParse({ incidentId: randomUUID(), toDriverId: randomUUID(), code: "1" }).success
    ).toBe(false);
  });

  it("ConfirmHandoverRequest đúng 6 chữ số", () => {
    expect(ConfirmHandoverRequestSchema.safeParse({ code: "000123" }).success).toBe(true);
    for (const code of ["12345", "1234567", "12a456", " 123456", 123456]) {
      expect(ConfirmHandoverRequestSchema.safeParse({ code }).success).toBe(false);
    }
  });
});

describe("route QS-11 đã được mount", () => {
  const app = createApiApp({ checkDbReady: async () => true });
  it.each([
    ["post", `/api/v1/orders/${randomUUID()}/incidents`],
    ["get", "/api/v1/incidents"],
    ["post", "/api/v1/handovers"],
    ["get", "/api/v1/handovers"],
    ["post", `/api/v1/handovers/${randomUUID()}/confirm`],
    ["post", `/api/v1/handovers/${randomUUID()}/cancel`]
  ] as const)("%s %s không có token → 401", async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });
});
