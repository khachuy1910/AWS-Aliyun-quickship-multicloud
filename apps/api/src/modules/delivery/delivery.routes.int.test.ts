/**
 * QS-08 (P4) — Integration test qua HTTP thật (Express + supertest) trên MySQL 8.4 thật.
 *
 * Chạy:  TEST_MYSQL_URL=mysql://root:<pass>@127.0.0.1:3307 npx vitest run apps/api/src/modules/delivery
 * Mỗi lần chạy tạo database riêng từ contracts/schema.sql rồi xóa. Không có TEST_MYSQL_URL thì SKIP.
 *
 * Kiểm tra phần service test chưa phủ: auth/role thật của P3, envelope lỗi, X-Request-Id,
 * Idempotency-Key (bắt buộc, replay, khác payload, đồng thời) và response khớp contract.
 */
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpDbEnv, type HttpDbEnv, type TestUser } from "../../../test/support/http-db.js";
import { contractErrors, responseSchema } from "../../../test/support/openapi-contract.js";

const MYSQL_URL = process.env.TEST_MYSQL_URL;

const ORDER_200 = responseSchema("/api/v1/orders/{orderId}/assign", "post", "200");
const DRIVERS_200 = responseSchema("/api/v1/drivers", "get", "200");
const ERROR_SCHEMA = { $ref: "#/components/schemas/Error" };

describe.skipIf(!MYSQL_URL)("QS-08 route HTTP — MySQL thật", () => {
  let env: HttpDbEnv;

  beforeAll(async () => {
    env = await createHttpDbEnv(MYSQL_URL as string, "qs_p4_http");
  }, 60_000);

  afterAll(async () => {
    await env?.close();
  });

  // ---------- fixtures (dữ liệu giả), dùng helper chung test/support/http-db.ts ----------
  const createUser = (role: TestUser["role"], isActive = true) => env.createUser(role, isActive);
  const createOrder = (sender: TestUser) => env.createOrder(sender);
  const createProof = (orderId: string, uploader: TestUser) => env.createProof(orderId, uploader);
  const orderState = (orderId: string) => env.orderState(orderId);
  const idempotencyRows = (actorId: string) =>
    env.count("SELECT COUNT(*) FROM idempotency_records WHERE actor_id = ?", [actorId]);

  function post(user: TestUser, orderId: string, action: string, body?: unknown, key: string | null = randomUUID()) {
    let req = request(env.app).post(`/api/v1/orders/${orderId}/${action}`).set("Authorization", `Bearer ${user.token}`);
    if (key !== null) req = req.set("Idempotency-Key", key);
    return body === undefined ? req.send() : req.send(body as object);
  }

  function expectError(res: request.Response, status: number, code: string) {
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(code);
    expect(res.body.error.requestId).toBe(res.headers["x-request-id"]);
    expect(contractErrors(res.body, ERROR_SCHEMA)).toEqual([]);
  }

  // ---------- J2 + J4 qua HTTP ----------
  it("J2: assign → pickup → start-delivery → deliver, mọi response khớp contract Order", async () => {
    const [sender, dispatcher, driver] = await Promise.all([
      createUser("SENDER"),
      createUser("DISPATCHER"),
      createUser("DRIVER")
    ]);
    const orderId = await createOrder(sender);

    const steps: Array<[TestUser, string, unknown, string]> = [
      [dispatcher, "assign", { driverId: driver.id }, "ASSIGNED"],
      [driver, "pickup", undefined, "PICKED_UP"],
      [driver, "start-delivery", undefined, "IN_TRANSIT"]
    ];
    let version = 1;
    for (const [actor, action, body, status] of steps) {
      const res = await post(actor, orderId, action, body);
      expect(res.status, `${action}: ${JSON.stringify(res.body)}`).toBe(200);
      expect(contractErrors(res.body, ORDER_200)).toEqual([]);
      expect(res.body.data.status).toBe(status);
      expect(res.body.data.version).toBe(++version);
      expect(res.headers["x-request-id"]).toBeTruthy();
      expect(res.headers["idempotent-replay"]).toBeUndefined();
    }

    const proofId = await createProof(orderId, driver);
    const delivered = await post(driver, orderId, "deliver", { proofId });
    expect(delivered.status).toBe(200);
    expect(contractErrors(delivered.body, ORDER_200)).toEqual([]);
    expect(delivered.body.data).toMatchObject({ status: "DELIVERED", currentDriverId: null, version: 5 });
    expect(await orderState(orderId)).toMatchObject({ status: "DELIVERED", events: 4, activeDrivers: [] });
  });

  it("J4: fail-delivery → retry-delivery (giữ driver) → fail → return", async () => {
    const [sender, dispatcher, driver] = await Promise.all([
      createUser("SENDER"),
      createUser("DISPATCHER"),
      createUser("DRIVER")
    ]);
    const orderId = await createOrder(sender);
    expect((await post(dispatcher, orderId, "assign", { driverId: driver.id })).status).toBe(200);
    expect((await post(driver, orderId, "pickup")).status).toBe(200);
    expect((await post(driver, orderId, "start-delivery")).status).toBe(200);
    expect((await post(driver, orderId, "fail-delivery", { reason: "Không liên lạc được người nhận" })).body.data.status).toBe(
      "DELIVERY_FAILED"
    );
    const retried = await post(dispatcher, orderId, "retry-delivery", { reason: "Hẹn lại buổi chiều" });
    expect(retried.body.data).toMatchObject({ status: "IN_TRANSIT", currentDriverId: driver.id });
    expect((await post(driver, orderId, "fail-delivery", { reason: "Vẫn vắng nhà" })).status).toBe(200);
    const returned = await post(dispatcher, orderId, "return", { reason: "Đã hoàn hàng cho người gửi" });
    expect(returned.status).toBe(200);
    expect(returned.body.data).toMatchObject({ status: "RETURNED", currentDriverId: null });
    expect(contractErrors(returned.body, ORDER_200)).toEqual([]);
  });

  // ---------- Idempotency ----------
  it("replay cùng key + cùng body: trả đúng response cũ, không đổi DB lần hai", async () => {
    const [sender, dispatcher, driver] = await Promise.all([
      createUser("SENDER"),
      createUser("DISPATCHER"),
      createUser("DRIVER")
    ]);
    const orderId = await createOrder(sender);
    const key = randomUUID();

    const first = await post(dispatcher, orderId, "assign", { driverId: driver.id }, key);
    expect(first.status).toBe(200);
    const before = await orderState(orderId);

    const replay = await post(dispatcher, orderId, "assign", { driverId: driver.id }, key.toUpperCase());
    expect(replay.status).toBe(200);
    expect(replay.headers["idempotent-replay"]).toBe("true");
    expect(replay.body).toEqual(first.body);
    expect(await orderState(orderId)).toEqual(before);

    // Key mới cho cùng thao tác: trạng thái đã vượt qua → 409 (docs/03-domain.md).
    expectError(await post(dispatcher, orderId, "assign", { driverId: driver.id }), 409, "STATE_CONFLICT");
  });

  it("cùng key nhưng body khác → 409 IDEMPOTENCY_CONFLICT, không đổi DB", async () => {
    const [sender, dispatcher, d1, d2] = await Promise.all([
      createUser("SENDER"),
      createUser("DISPATCHER"),
      createUser("DRIVER"),
      createUser("DRIVER")
    ]);
    const orderId = await createOrder(sender);
    const key = randomUUID();
    expect((await post(dispatcher, orderId, "assign", { driverId: d1.id }, key)).status).toBe(200);
    const before = await orderState(orderId);
    expectError(await post(dispatcher, orderId, "assign", { driverId: d2.id }, key), 409, "IDEMPOTENCY_CONFLICT");
    expect(await orderState(orderId)).toEqual(before);
  });

  it("hai request đồng thời cùng key: cả hai nhận cùng response, chỉ một lần ghi DB", async () => {
    const [sender, dispatcher, driver] = await Promise.all([
      createUser("SENDER"),
      createUser("DISPATCHER"),
      createUser("DRIVER")
    ]);
    const orderId = await createOrder(sender);
    const key = randomUUID();
    const [a, b] = await Promise.all([
      post(dispatcher, orderId, "assign", { driverId: driver.id }, key),
      post(dispatcher, orderId, "assign", { driverId: driver.id }, key)
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body).toEqual(b.body);
    expect([a.headers["idempotent-replay"], b.headers["idempotent-replay"]].filter(Boolean)).toEqual(["true"]);
    expect(await orderState(orderId)).toMatchObject({ status: "ASSIGNED", version: 2, events: 1, activeDrivers: [driver.id] });
  });

  it("T06 qua HTTP: hai dispatcher, hai key khác nhau, đồng thời → một 200, một 409", async () => {
    const [sender, disp1, disp2, d1, d2] = await Promise.all([
      createUser("SENDER"),
      createUser("DISPATCHER"),
      createUser("ADMIN"),
      createUser("DRIVER"),
      createUser("DRIVER")
    ]);
    const orderId = await createOrder(sender);
    const results = await Promise.all([
      post(disp1, orderId, "assign", { driverId: d1.id }),
      post(disp2, orderId, "assign", { driverId: d2.id })
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const state = await orderState(orderId);
    expect(state).toMatchObject({ version: 2, events: 1 });
    expect(state.activeDrivers).toHaveLength(1);
  });

  it("lỗi nghiệp vụ không được cache: cùng key gửi lại sau khi điều kiện thay đổi thì chạy thật", async () => {
    const [sender, dispatcher, driver] = await Promise.all([
      createUser("SENDER"),
      createUser("DISPATCHER"),
      createUser("DRIVER")
    ]);
    const orderId = await createOrder(sender);
    const key = randomUUID();
    // Chưa assign → pickup 404 (driver chưa được giao).
    expectError(await post(driver, orderId, "pickup", undefined, key), 404, "NOT_FOUND");
    expect(await idempotencyRows(driver.id)).toBe(0);
    expect((await post(dispatcher, orderId, "assign", { driverId: driver.id })).status).toBe(200);
    const ok = await post(driver, orderId, "pickup", undefined, key);
    expect(ok.status).toBe(200);
    expect(ok.headers["idempotent-replay"]).toBeUndefined();
    expect(await idempotencyRows(driver.id)).toBe(1);
  });

  // ---------- Lỗi đầu vào và phân quyền ----------
  it("thiếu hoặc sai Idempotency-Key → 400, không đổi DB", async () => {
    const [sender, dispatcher, driver] = await Promise.all([
      createUser("SENDER"),
      createUser("DISPATCHER"),
      createUser("DRIVER")
    ]);
    const orderId = await createOrder(sender);
    expectError(await post(dispatcher, orderId, "assign", { driverId: driver.id }, null), 400, "VALIDATION_ERROR");
    expectError(await post(dispatcher, orderId, "assign", { driverId: driver.id }, "not-a-uuid"), 400, "VALIDATION_ERROR");
    expect(await orderState(orderId)).toMatchObject({ status: "PENDING", version: 1, events: 0 });
  });

  it("body/path sai → 400 VALIDATION_ERROR (không phải 500)", async () => {
    const [sender, dispatcher, driver] = await Promise.all([
      createUser("SENDER"),
      createUser("DISPATCHER"),
      createUser("DRIVER")
    ]);
    const orderId = await createOrder(sender);
    const extra = await post(dispatcher, orderId, "assign", { driverId: driver.id, note: "x" });
    expectError(extra, 400, "VALIDATION_ERROR");
    expect(extra.body.error.details).toBeDefined();
    expectError(await post(dispatcher, orderId, "assign", { driverId: "abc" }), 400, "VALIDATION_ERROR");
    expectError(await post(dispatcher, orderId, "assign"), 400, "VALIDATION_ERROR");
    expectError(await post(dispatcher, "not-a-uuid", "assign", { driverId: driver.id }), 400, "VALIDATION_ERROR");
    expectError(await post(driver, orderId, "fail-delivery", { reason: "" }), 400, "VALIDATION_ERROR");
    expectError(await post(driver, orderId, "pickup", { foo: 1 }), 400, "VALIDATION_ERROR");
  });

  it("T05: sai role → 403; driver không được giao → 404; nhảy trạng thái → 409 có details", async () => {
    const [sender, dispatcher, driver, stranger] = await Promise.all([
      createUser("SENDER"),
      createUser("DISPATCHER"),
      createUser("DRIVER"),
      createUser("DRIVER")
    ]);
    const orderId = await createOrder(sender);
    expectError(await post(sender, orderId, "assign", { driverId: driver.id }), 403, "FORBIDDEN");
    expectError(await post(driver, orderId, "assign", { driverId: driver.id }), 403, "FORBIDDEN");
    expectError(await post(dispatcher, orderId, "pickup"), 403, "FORBIDDEN");

    expect((await post(dispatcher, orderId, "assign", { driverId: driver.id })).status).toBe(200);
    expectError(await post(stranger, orderId, "pickup"), 404, "NOT_FOUND");
    expectError(await post(dispatcher, randomUUID(), "assign", { driverId: driver.id }), 404, "NOT_FOUND");

    // T07: pickup rồi deliver thẳng.
    expect((await post(driver, orderId, "pickup")).status).toBe(200);
    const proofId = await createProof(orderId, driver);
    const skip = await post(driver, orderId, "deliver", { proofId });
    expectError(skip, 409, "STATE_CONFLICT");
    expect(skip.body.error.details).toMatchObject({ currentStatus: "PICKED_UP", expectedStatus: "IN_TRANSIT" });
  });

  it("T08 qua HTTP: deliver với proof của đơn khác → 409 PROOF_NOT_FOR_ORDER", async () => {
    const [sender, dispatcher, driver] = await Promise.all([
      createUser("SENDER"),
      createUser("DISPATCHER"),
      createUser("DRIVER")
    ]);
    const orderA = await createOrder(sender);
    const orderB = await createOrder(sender);
    expect((await post(dispatcher, orderA, "assign", { driverId: driver.id })).status).toBe(200);
    expect((await post(driver, orderA, "pickup")).status).toBe(200);
    expect((await post(driver, orderA, "start-delivery")).status).toBe(200);
    const foreignProof = await createProof(orderB, driver);
    const res = await post(driver, orderA, "deliver", { proofId: foreignProof });
    expectError(res, 409, "STATE_CONFLICT");
    expect(res.body.error.details).toMatchObject({ reason: "PROOF_NOT_FOR_ORDER" });
    expect((await orderState(orderA)).status).toBe("IN_TRANSIT");
  });

  it("assign cho driver bị vô hiệu → 409 DRIVER_NOT_AVAILABLE; token của user bị vô hiệu → 403 ACCOUNT_DISABLED", async () => {
    const [sender, dispatcher, disabledDriver] = await Promise.all([
      createUser("SENDER"),
      createUser("DISPATCHER"),
      createUser("DRIVER", false)
    ]);
    const orderId = await createOrder(sender);
    const res = await post(dispatcher, orderId, "assign", { driverId: disabledDriver.id });
    expectError(res, 409, "STATE_CONFLICT");
    expect(res.body.error.details).toMatchObject({ reason: "DRIVER_NOT_AVAILABLE" });
    expectError(await post(disabledDriver, orderId, "pickup"), 403, "ACCOUNT_DISABLED");
  });

  it("retry-delivery khi tài xế đã bị vô hiệu → 409 DRIVER_NOT_AVAILABLE, đơn giữ DELIVERY_FAILED và vẫn hoàn hàng được", async () => {
    const [sender, dispatcher, driver] = await Promise.all([
      createUser("SENDER"),
      createUser("DISPATCHER"),
      createUser("DRIVER")
    ]);
    const orderId = await createOrder(sender);
    expect((await post(dispatcher, orderId, "assign", { driverId: driver.id })).status).toBe(200);
    expect((await post(driver, orderId, "pickup")).status).toBe(200);
    expect((await post(driver, orderId, "start-delivery")).status).toBe(200);
    expect((await post(driver, orderId, "fail-delivery", { reason: "Vắng nhà" })).status).toBe(200);
    await env.db.query("UPDATE users SET is_active = FALSE WHERE id = ?", [driver.id]);
    const before = await orderState(orderId);

    const retry = await post(dispatcher, orderId, "retry-delivery", { reason: "Giao lại" });
    expectError(retry, 409, "STATE_CONFLICT");
    expect(retry.body.error.details).toMatchObject({ reason: "DRIVER_NOT_AVAILABLE" });
    expect(retry.body.error.message).toContain("hoàn hàng");
    expect(await orderState(orderId)).toEqual(before);

    const returned = await post(dispatcher, orderId, "return", { reason: "Hoàn hàng vì tài xế nghỉ việc" });
    expect(returned.status).toBe(200);
    expect(returned.body.data).toMatchObject({ status: "RETURNED", currentDriverId: null });
  });

  // ---------- GET /drivers ----------
  it("GET /drivers: DISPATCHER/ADMIN 200 khớp contract; DRIVER/SENDER 403; query lạ 400", async () => {
    const [dispatcher, adminUser, driver, sender] = await Promise.all([
      createUser("DISPATCHER"),
      createUser("ADMIN"),
      createUser("DRIVER"),
      createUser("SENDER")
    ]);
    for (const user of [dispatcher, adminUser]) {
      const res = await request(env.app)
        .get("/api/v1/drivers?page=1&pageSize=100")
        .set("Authorization", `Bearer ${user.token}`);
      expect(res.status).toBe(200);
      expect(contractErrors(res.body, DRIVERS_200)).toEqual([]);
      expect(res.body.data.map((u: { id: string }) => u.id)).toContain(driver.id);
      expect(res.body.data.every((u: { role: string; isActive: boolean }) => u.role === "DRIVER" && u.isActive)).toBe(true);
      expect(res.body.meta).toMatchObject({ page: 1, pageSize: 100 });
    }
    for (const user of [driver, sender]) {
      const res = await request(env.app).get("/api/v1/drivers").set("Authorization", `Bearer ${user.token}`);
      expectError(res, 403, "FORBIDDEN");
    }
    const bad = await request(env.app).get("/api/v1/drivers?pageSize=101").set("Authorization", `Bearer ${dispatcher.token}`);
    expectError(bad, 400, "VALIDATION_ERROR");
    const unknown = await request(env.app).get("/api/v1/drivers?sort=name").set("Authorization", `Bearer ${dispatcher.token}`);
    expectError(unknown, 400, "VALIDATION_ERROR");
  });
});
