import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ACTION_BODY_SCHEMAS,
  AssignRequestSchema,
  DeliverRequestSchema,
  NoBodySchema,
  OrderIdParamsSchema,
  ReasonRequestSchema
} from "./schemas.js";
import { DELIVERY_ACTIONS } from "./state-machine.js";

const UUID = "3f1c2b8e-9a4d-4c6e-8f21-7b5d0e9a1c34";

describe("QS-08 schemas — AssignRequest", () => {
  it("nhận driverId UUID", () => {
    expect(AssignRequestSchema.parse({ driverId: UUID })).toEqual({ driverId: UUID });
  });

  it.each([
    ["thiếu driverId", {}],
    ["driverId không phải UUID", { driverId: "driver-1" }],
    ["driverId không phải string", { driverId: 1 }],
    ["field lạ", { driverId: UUID, force: true }]
  ])("từ chối: %s", (_label, body) => {
    expect(AssignRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("QS-08 schemas — DeliverRequest", () => {
  it("nhận proofId UUID", () => {
    expect(DeliverRequestSchema.parse({ proofId: UUID })).toEqual({ proofId: UUID });
  });

  it.each([
    ["thiếu proofId", {}],
    ["proofId không phải UUID", { proofId: "abc" }],
    ["client gửi URL ảnh thay proofId", { proofId: UUID, proofUrl: "https://example.com/a.jpg" }]
  ])("từ chối: %s", (_label, body) => {
    expect(DeliverRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("QS-08 schemas — ReasonRequest", () => {
  it("nhận reason độ dài 1 và 500", () => {
    expect(ReasonRequestSchema.safeParse({ reason: "x" }).success).toBe(true);
    expect(ReasonRequestSchema.safeParse({ reason: "x".repeat(500) }).success).toBe(true);
  });

  it.each([
    ["thiếu reason", {}],
    ["reason rỗng", { reason: "" }],
    ["reason 501 ký tự", { reason: "x".repeat(501) }],
    ["field lạ", { reason: "vắng nhà", note: "x" }]
  ])("từ chối: %s", (_label, body) => {
    expect(ReasonRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("QS-08 schemas — pickup/start-delivery không có body", () => {
  it("nhận body vắng mặt hoặc rỗng", () => {
    expect(NoBodySchema.safeParse(undefined).success).toBe(true);
    expect(NoBodySchema.safeParse({}).success).toBe(true);
  });

  it("từ chối field lạ", () => {
    expect(NoBodySchema.safeParse({ status: "DELIVERED" }).success).toBe(false);
  });
});

describe("QS-08 schemas — path orderId", () => {
  it("nhận UUID, từ chối id khác", () => {
    expect(OrderIdParamsSchema.safeParse({ orderId: UUID }).success).toBe(true);
    expect(OrderIdParamsSchema.safeParse({ orderId: "123" }).success).toBe(false);
    // ID seed không mang version RFC 4122 vẫn phải hợp lệ (giống validator zod v3 của P3).
    expect(OrderIdParamsSchema.safeParse({ orderId: "20000000-0000-0000-0000-000000000010" }).success).toBe(true);
    expect(AssignRequestSchema.safeParse({ driverId: "10000000-0000-0000-0000-000000000005" }).success).toBe(true);
    expect(DeliverRequestSchema.safeParse({ proofId: "20000000-0000-0000-0000-00000000001g" }).success).toBe(false);
  });
});

describe("QS-08 schemas — đồng bộ với contracts/openapi.json", () => {
  type JsonSchema = {
    $ref?: string;
    required?: string[];
    additionalProperties?: boolean;
    properties?: Record<string, { minLength?: number; maxLength?: number; format?: string }>;
  };
  const spec = JSON.parse(
    readFileSync(new URL("../../../../../contracts/openapi.json", import.meta.url), "utf8")
  ) as {
    paths: Record<string, { post: { requestBody?: { content: { "application/json": { schema: JsonSchema } } } } }>;
    components: { schemas: Record<string, JsonSchema> };
  };

  const expectedRef: Record<string, string | undefined> = {
    assign: "AssignRequest",
    reassign: "AssignRequest",
    pickup: undefined,
    "start-delivery": undefined,
    deliver: "DeliverRequest",
    "fail-delivery": "ReasonRequest",
    "retry-delivery": "ReasonRequest",
    return: "ReasonRequest"
  };

  it.each([...DELIVERY_ACTIONS])("requestBody của %s đúng schema", (action) => {
    const body = spec.paths[`/api/v1/orders/{orderId}/${action}`].post.requestBody;
    const ref = body?.content["application/json"].schema.$ref?.split("/").pop();
    expect(ref).toBe(expectedRef[action]);
    expect(ACTION_BODY_SCHEMAS[action]).toBeDefined();
  });

  it("field bắt buộc và giới hạn độ dài trùng contract", () => {
    const s = spec.components.schemas;
    expect(s.AssignRequest).toMatchObject({ required: ["driverId"], additionalProperties: false });
    expect(s.DeliverRequest).toMatchObject({ required: ["proofId"], additionalProperties: false });
    expect(s.ReasonRequest).toMatchObject({
      required: ["reason"],
      additionalProperties: false,
      properties: { reason: { minLength: 1, maxLength: 500 } }
    });
  });
});
