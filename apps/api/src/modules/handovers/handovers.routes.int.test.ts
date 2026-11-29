/**
 * QS-11 (P4) — Integration test qua HTTP thật trên MySQL 8.4 thật: sự cố và bàn giao (J5, T13–T15, CP5).
 *
 * Chạy:  TEST_MYSQL_URL=mysql://root:<pass>@127.0.0.1:3307 npx vitest run apps/api/src/modules/handovers
 * Không có TEST_MYSQL_URL thì SKIP (không báo pass).
 */
import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { contractErrors, responseSchema } from "../../../test/support/openapi-contract.js";
import { createHttpDbEnv, type HttpDbEnv, type TestUser } from "../../../test/support/http-db.js";

const MYSQL_URL = process.env.TEST_MYSQL_URL;

const INCIDENT_201 = responseSchema("/api/v1/orders/{orderId}/incidents", "post", "201");
const INCIDENTS_200 = responseSchema("/api/v1/incidents", "get", "200");
const CREATED_HANDOVER_201 = responseSchema("/api/v1/handovers", "post", "201");
const HANDOVERS_200 = responseSchema("/api/v1/handovers", "get", "200");
const HANDOVER_200 = responseSchema("/api/v1/handovers/{handoverId}/confirm", "post", "200");
const ERROR_SCHEMA = { $ref: "#/components/schemas/Error" };

describe.skipIf(!MYSQL_URL)("QS-11 sự cố và bàn giao qua HTTP — MySQL thật", () => {
  let env: HttpDbEnv;

  beforeAll(async () => {
    env = await createHttpDbEnv(MYSQL_URL as string, "qs_p4_handover");
  }, 60_000);

  afterAll(async () => {
    await env?.close();
  });

  // ---------- helpers ----------
  function post(user: TestUser, path: string, body?: unknown, key: string | null = randomUUID()) {
    let req = request(env.app).post(`/api/v1${path}`).set("Authorization", `Bearer ${user.token}`);
    if (key !== null) req = req.set("Idempotency-Key", key);
    return body === undefined ? req.send() : req.send(body as object);
  }
  const get = (user: TestUser, path: string) =>
    request(env.app).get(`/api/v1${path}`).set("Authorization", `Bearer ${user.token}`);

  function expectError(res: request.Response, status: number, code: string, reason?: string) {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    expect(res.body.error.code).toBe(code);
    if (reason) expect(res.body.error.details?.reason).toBe(reason);
    expect(res.body.error.requestId).toBe(res.headers["x-request-id"]);
    expect(contractErrors(res.body, ERROR_SCHEMA)).toEqual([]);
  }

  const orderState = (orderId: string) => env.orderState(orderId);

  async function handoverRow(id: string) {
    const [[h]] = await env.db.query<RowDataPacket[]>(
      "SELECT status, failed_attempts, code_hash FROM handovers WHERE id = ?",
      [id]
    );
    return { status: h.status as string, failedAttempts: Number(h.failed_attempts), codeHash: h.code_hash as string };
  }

  /** Bất biến: tối đa một assignment active và khớp current_driver_id. */
  const expectInvariant = (orderId: string) => env.expectInvariant(orderId);

  interface Scenario {
    dispatcher: TestUser;
    driver1: TestUser;
    driver2: TestUser;
    orderId: string;
  }

  /** Đơn IN_TRANSIT do driver1 giữ. */
  async function inTransitOrder(): Promise<Scenario> {
    const [sender, dispatcher, driver1, driver2] = await Promise.all([
      env.createUser("SENDER"),
      env.createUser("DISPATCHER"),
      env.createUser("DRIVER"),
      env.createUser("DRIVER")
    ]);
    const orderId = await env.createOrder(sender);
    expect((await post(dispatcher, `/orders/${orderId}/assign`, { driverId: driver1.id })).status).toBe(200);
    expect((await post(driver1, `/orders/${orderId}/pickup`)).status).toBe(200);
    expect((await post(driver1, `/orders/${orderId}/start-delivery`)).status).toBe(200);
    return { dispatcher, driver1, driver2, orderId };
  }

  async function reportIncident(s: Scenario): Promise<string> {
    const res = await post(s.driver1, `/orders/${s.orderId}/incidents`, { reason: "Xe hỏng giữa đường" });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.data.id as string;
  }

  async function requestHandover(s: Scenario, incidentId: string, key = randomUUID()) {
    const res = await post(s.dispatcher, "/handovers", { incidentId, toDriverId: s.driver2.id }, key);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return { id: res.body.data.handover.id as string, code: res.body.data.confirmationCode as string, res };
  }

  const wrongCode = (code: string) => ((Number(code) + 1) % 1_000_000).toString().padStart(6, "0");

  // ---------- J5 / T14 / CP5 ----------
  it("J5: báo sự cố → tạo bàn giao → driver mới xác nhận; driver cũ mất quyền (T14, CP5)", async () => {
    const s = await inTransitOrder();
    const v0 = (await orderState(s.orderId)).version;

    const incident = await post(s.driver1, `/orders/${s.orderId}/incidents`, { reason: "Xe hỏng giữa đường" });
    expect(incident.status).toBe(201);
    expect(contractErrors(incident.body, INCIDENT_201)).toEqual([]);
    expect(incident.body.data).toMatchObject({ orderId: s.orderId, reportedBy: s.driver1.id, status: "OPEN" });
    const incidentId = incident.body.data.id as string;

    const list = await get(s.dispatcher, "/incidents?page=1&pageSize=50");
    expect(list.status).toBe(200);
    expect(contractErrors(list.body, INCIDENTS_200)).toEqual([]);
    expect(list.body.data.map((i: { id: string }) => i.id)).toContain(incidentId);

    const created = await requestHandover(s, incidentId);
    expect(contractErrors(created.res.body, CREATED_HANDOVER_201)).toEqual([]);
    expect(created.code).toMatch(/^[0-9]{6}$/);
    expect(created.res.body.data.handover).toMatchObject({
      status: "PENDING",
      fromDriverId: s.driver1.id,
      toDriverId: s.driver2.id,
      incidentId
    });
    const expiresIn = Date.parse(created.res.body.data.handover.expiresAt) - Date.parse(created.res.body.data.handover.createdAt);
    expect(expiresIn).toBe(15 * 60 * 1000);

    // Hai tài xế liên quan đều thấy yêu cầu; dispatcher thấy tất cả.
    for (const user of [s.driver1, s.driver2, s.dispatcher]) {
      const res = await get(user, "/handovers?page=1&pageSize=50");
      expect(res.status).toBe(200);
      expect(contractErrors(res.body, HANDOVERS_200)).toEqual([]);
      expect(res.body.data.map((h: { id: string }) => h.id)).toContain(created.id);
    }

    const confirmed = await post(s.driver2, `/handovers/${created.id}/confirm`, { code: created.code });
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    expect(contractErrors(confirmed.body, HANDOVER_200)).toEqual([]);
    expect(confirmed.body.data.status).toBe("CONFIRMED");

    const after = await expectInvariant(s.orderId);
    expect(after).toMatchObject({ status: "IN_TRANSIT", currentDriverId: s.driver2.id });
    expect(after.version).toBe(v0 + 3); // incident, handover requested, handover completed
    expect(await env.count("SELECT COUNT(*) FROM incidents WHERE id = ? AND status = 'RESOLVED'", [incidentId])).toBe(1);
    expect(
      await env.count("SELECT COUNT(*) FROM tracking_events WHERE order_id = ? AND event_type = 'HANDOVER_COMPLETED'", [
        s.orderId
      ])
    ).toBe(1);
    expect(
      await env.count("SELECT COUNT(*) FROM assignments WHERE order_id = ? AND end_reason = 'HANDOVER'", [s.orderId])
    ).toBe(1);

    // T14: driver cũ không còn thao tác được; driver mới tiếp tục giao.
    expectError(await post(s.driver1, `/orders/${s.orderId}/fail-delivery`, { reason: "thử" }), 404, "NOT_FOUND");
    expectError(await post(s.driver1, `/orders/${s.orderId}/incidents`, { reason: "thử" }), 404, "NOT_FOUND");
    expect((await get(s.driver1, `/orders/${s.orderId}`)).status).toBe(404);
    const proofId = await env.createProof(s.orderId, s.driver2);
    const delivered = await post(s.driver2, `/orders/${s.orderId}/deliver`, { proofId });
    expect(delivered.status).toBe(200);
    expect(delivered.body.data).toMatchObject({ status: "DELIVERED", currentDriverId: null });
  });

  it("T14: replay xác nhận không bàn giao lần hai; key mới → 409 HANDOVER_CONFIRMED", async () => {
    const s = await inTransitOrder();
    const created = await requestHandover(s, await reportIncident(s));
    const key = randomUUID();
    const first = await post(s.driver2, `/handovers/${created.id}/confirm`, { code: created.code }, key);
    expect(first.status).toBe(200);
    const before = await orderState(s.orderId);

    const replay = await post(s.driver2, `/handovers/${created.id}/confirm`, { code: created.code }, key);
    expect(replay.status).toBe(200);
    expect(replay.headers["idempotent-replay"]).toBe("true");
    expect(replay.body).toEqual(first.body);
    expect(await orderState(s.orderId)).toEqual(before);
    expect(await env.count("SELECT COUNT(*) FROM assignments WHERE order_id = ?", [s.orderId])).toBe(2);

    expectError(
      await post(s.driver2, `/handovers/${created.id}/confirm`, { code: created.code }),
      409,
      "STATE_CONFLICT",
      "HANDOVER_CONFIRMED"
    );
  });

  // ---------- mã một lần + mã hóa idempotency ----------
  it("mã chỉ lưu bcrypt hash; response idempotency được mã hóa; replay trả lại cùng mã", async () => {
    const s = await inTransitOrder();
    const incidentId = await reportIncident(s);
    const key = randomUUID();
    const created = await requestHandover(s, incidentId, key);

    const row = await handoverRow(created.id);
    expect(row.codeHash).toMatch(/^\$2[aby]\$/);
    expect(row.codeHash).not.toContain(created.code);

    const [records] = await env.db.query<RowDataPacket[]>(
      "SELECT CAST(response_body AS CHAR) AS body FROM idempotency_records WHERE actor_id = ?",
      [s.dispatcher.id]
    );
    const stored = records.map((r) => r.body as string).find((b) => b.includes("aes-256-gcm"));
    expect(stored).toBeDefined();
    expect(stored).not.toContain(created.code);
    expect(stored).not.toContain(created.id);

    const replay = await post(s.dispatcher, "/handovers", { incidentId, toDriverId: s.driver2.id }, key);
    expect(replay.status).toBe(201);
    expect(replay.headers["idempotent-replay"]).toBe("true");
    expect(replay.body).toEqual(created.res.body);
    expect(await env.count("SELECT COUNT(*) FROM handovers WHERE order_id = ?", [s.orderId])).toBe(1);
  });

  it("thiếu IDEMPOTENCY_ENCRYPTION_KEY → 500, không tạo bàn giao, không lưu mã dạng rõ", async () => {
    const s = await inTransitOrder();
    const incidentId = await reportIncident(s);
    const { config } = await import("../../common/config.js");
    const saved = config.idempotency.encryptionKey;
    const recordsBefore = await env.count("SELECT COUNT(*) FROM idempotency_records WHERE actor_id = ?", [s.dispatcher.id]);
    config.idempotency.encryptionKey = "";
    try {
      const res = await post(s.dispatcher, "/handovers", { incidentId, toDriverId: s.driver2.id });
      expectError(res, 500, "INTERNAL_ERROR");
    } finally {
      config.idempotency.encryptionKey = saved;
    }
    expect(await env.count("SELECT COUNT(*) FROM handovers WHERE order_id = ?", [s.orderId])).toBe(0);
    expect(await env.count("SELECT COUNT(*) FROM idempotency_records WHERE actor_id = ?", [s.dispatcher.id])).toBe(
      recordsBefore
    );
  });

  // ---------- T13 ----------
  it("T13: sai mã tăng attempts và được commit; lần sai thứ 5 → LOCKED; mã đúng sau đó vẫn bị từ chối", async () => {
    const s = await inTransitOrder();
    const incidentId = await reportIncident(s);
    const created = await requestHandover(s, incidentId);
    const before = await orderState(s.orderId);
    const bad = wrongCode(created.code);

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await post(s.driver2, `/handovers/${created.id}/confirm`, { code: bad });
      expectError(res, 409, "STATE_CONFLICT", "INVALID_CODE");
      expect(res.body.error.details.remainingAttempts).toBe(5 - attempt);
      expect(res.body.error.message).toContain(`Còn ${5 - attempt} lần`);
      expect(await handoverRow(created.id)).toMatchObject({ status: "PENDING", failedAttempts: attempt });
    }
    expectError(await post(s.driver2, `/handovers/${created.id}/confirm`, { code: bad }), 409, "STATE_CONFLICT", "HANDOVER_LOCKED");
    expect(await handoverRow(created.id)).toMatchObject({ status: "LOCKED", failedAttempts: 5 });

    expectError(
      await post(s.driver2, `/handovers/${created.id}/confirm`, { code: created.code }),
      409,
      "STATE_CONFLICT",
      "HANDOVER_LOCKED"
    );
    // Không chuyển quyền: order và assignment giữ nguyên.
    expect(await orderState(s.orderId)).toEqual(before);
    // Lỗi không được cache trong idempotency.
    expect(await env.count("SELECT COUNT(*) FROM idempotency_records WHERE actor_id = ?", [s.driver2.id])).toBe(0);

    // Sau LOCKED, dispatcher tạo được yêu cầu mới vì incident vẫn OPEN.
    const again = await requestHandover(s, incidentId);
    expect((await post(s.driver2, `/handovers/${again.id}/confirm`, { code: again.code })).status).toBe(200);
  });

  it("T13: gửi lại cùng key với cùng mã sai vẫn tính là một lần sai mới (lỗi không cache)", async () => {
    const s = await inTransitOrder();
    const created = await requestHandover(s, await reportIncident(s));
    const key = randomUUID();
    const bad = wrongCode(created.code);
    await post(s.driver2, `/handovers/${created.id}/confirm`, { code: bad }, key);
    await post(s.driver2, `/handovers/${created.id}/confirm`, { code: bad }, key);
    expect((await handoverRow(created.id)).failedAttempts).toBe(2);
  });

  it("T13: mã hết hạn → 409 HANDOVER_EXPIRED, trạng thái EXPIRED được commit; tạo yêu cầu mới được", async () => {
    const s = await inTransitOrder();
    const incidentId = await reportIncident(s);
    const created = await requestHandover(s, incidentId);
    await env.db.query("UPDATE handovers SET expires_at = DATE_SUB(NOW(3), INTERVAL 1 SECOND) WHERE id = ?", [created.id]);

    // Danh sách hiển thị EXPIRED ngay cả khi DB còn PENDING.
    const listed = await get(s.driver2, "/handovers");
    expect(listed.body.data.find((h: { id: string }) => h.id === created.id).status).toBe("EXPIRED");

    const before = await orderState(s.orderId);
    expectError(
      await post(s.driver2, `/handovers/${created.id}/confirm`, { code: created.code }),
      409,
      "STATE_CONFLICT",
      "HANDOVER_EXPIRED"
    );
    expect((await handoverRow(created.id)).status).toBe("EXPIRED");
    expect(await orderState(s.orderId)).toEqual(before);

    const again = await requestHandover(s, incidentId);
    expect(again.id).not.toBe(created.id);
  });

  it("yêu cầu PENDING đã quá hạn (chưa ai chạm vào) không chặn việc tạo yêu cầu mới", async () => {
    const s = await inTransitOrder();
    const incidentId = await reportIncident(s);
    const stale = await requestHandover(s, incidentId);
    await env.db.query("UPDATE handovers SET expires_at = DATE_SUB(NOW(3), INTERVAL 1 SECOND) WHERE id = ?", [stale.id]);
    expect((await handoverRow(stale.id)).status).toBe("PENDING");

    const fresh = await requestHandover(s, incidentId);
    expect(fresh.id).not.toBe(stale.id);
    expect((await handoverRow(stale.id)).status).toBe("EXPIRED");
    expect(await env.count("SELECT COUNT(*) FROM handovers WHERE order_id = ? AND status = 'PENDING'", [s.orderId])).toBe(1);
  });

  it("T13: sai role → 403; tài xế không phải người nhận → 404", async () => {
    const s = await inTransitOrder();
    const created = await requestHandover(s, await reportIncident(s));
    const [stranger, sender] = await Promise.all([env.createUser("DRIVER"), env.createUser("SENDER")]);

    expectError(await post(s.dispatcher, `/handovers/${created.id}/confirm`, { code: created.code }), 403, "FORBIDDEN");
    expectError(await post(sender, "/handovers", { incidentId: randomUUID(), toDriverId: s.driver2.id }), 403, "FORBIDDEN");
    expectError(await post(s.driver1, "/handovers", { incidentId: randomUUID(), toDriverId: s.driver2.id }), 403, "FORBIDDEN");
    expectError(await post(s.driver2, `/handovers/${created.id}/cancel`, { reason: "x" }), 403, "FORBIDDEN");
    expectError(await get(s.driver1, "/incidents"), 403, "FORBIDDEN");

    // Người giao và người ngoài cuộc đều không xác nhận được, kể cả với mã đúng.
    expectError(await post(stranger, `/handovers/${created.id}/confirm`, { code: created.code }), 404, "NOT_FOUND");
    expectError(await post(s.driver1, `/handovers/${created.id}/confirm`, { code: created.code }), 404, "NOT_FOUND");
    expect((await handoverRow(created.id)).failedAttempts).toBe(0);
    const strangerList = await get(stranger, "/handovers");
    expect(strangerList.body.data.map((h: { id: string }) => h.id)).not.toContain(created.id);
  });

  // ---------- quy tắc tạo bàn giao / sự cố ----------
  it("tạo bàn giao: một PENDING mỗi đơn; driver nhận phải khác và active; incident phải OPEN", async () => {
    const s = await inTransitOrder();
    const incidentId = await reportIncident(s);
    const disabled = await env.createUser("DRIVER", false);

    expectError(
      await post(s.dispatcher, "/handovers", { incidentId, toDriverId: s.driver1.id }),
      409,
      "STATE_CONFLICT",
      "SAME_DRIVER"
    );
    expectError(
      await post(s.dispatcher, "/handovers", { incidentId, toDriverId: disabled.id }),
      409,
      "STATE_CONFLICT",
      "DRIVER_NOT_AVAILABLE"
    );
    expectError(await post(s.dispatcher, "/handovers", { incidentId: randomUUID(), toDriverId: s.driver2.id }), 404, "NOT_FOUND");

    const first = await requestHandover(s, incidentId);
    const duplicate = await post(s.dispatcher, "/handovers", { incidentId, toDriverId: s.driver2.id });
    expectError(duplicate, 409, "STATE_CONFLICT", "HANDOVER_PENDING_EXISTS");
    // Đủ dữ liệu để UI chỉ ra yêu cầu đang chờ (ai nhận, hết hạn lúc nào) và gợi ý hủy trước.
    expect(duplicate.body.error.details).toMatchObject({
      handoverId: first.id,
      toDriverId: s.driver2.id,
      expiresAt: first.res.body.data.handover.expiresAt
    });
    expect(duplicate.body.error.message).toContain("Hủy yêu cầu đó trước");
  });

  it("tạo bàn giao từ danh sách sự cố đã cũ: đơn đã giao → ORDER_ALREADY_FINISHED; sự cố đã bàn giao → INCIDENT_NOT_OPEN", async () => {
    // Đơn đã giao xong: deliver đóng sự cố trong cùng transaction, nhưng UI của dispatcher có thể còn hiển thị nó.
    const delivered = await inTransitOrder();
    const staleIncident = await reportIncident(delivered);
    const proofId = await env.createProof(delivered.orderId, delivered.driver1);
    expect((await post(delivered.driver1, `/orders/${delivered.orderId}/deliver`, { proofId })).status).toBe(200);
    const finished = await post(delivered.dispatcher, "/handovers", {
      incidentId: staleIncident,
      toDriverId: delivered.driver2.id
    });
    expectError(finished, 409, "STATE_CONFLICT", "ORDER_ALREADY_FINISHED");
    expect(finished.body.error.details.currentStatus).toBe("DELIVERED");
    expect(finished.body.error.message).toContain("đã giao thành công");

    // Sự cố đã được giải quyết bằng một bàn giao trước đó, đơn vẫn đang giao với tài xế mới.
    const s = await inTransitOrder();
    const incidentId = await reportIncident(s);
    const done = await requestHandover(s, incidentId);
    expect((await post(s.driver2, `/handovers/${done.id}/confirm`, { code: done.code })).status).toBe(200);
    const driver3 = await env.createUser("DRIVER");
    const resolved = await post(s.dispatcher, "/handovers", { incidentId, toDriverId: driver3.id });
    expectError(resolved, 409, "STATE_CONFLICT", "INCIDENT_NOT_OPEN");
    expect(resolved.body.error.message).toContain("báo sự cố mới");
    expect(await env.count("SELECT COUNT(*) FROM handovers WHERE order_id = ?", [s.orderId])).toBe(1);
  });

  it("hai dispatcher tạo bàn giao đồng thời → một 201, một 409", async () => {
    const s = await inTransitOrder();
    const incidentId = await reportIncident(s);
    const [other, driver3] = await Promise.all([env.createUser("ADMIN"), env.createUser("DRIVER")]);
    const results = await Promise.all([
      post(s.dispatcher, "/handovers", { incidentId, toDriverId: s.driver2.id }),
      post(other, "/handovers", { incidentId, toDriverId: driver3.id })
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await env.count("SELECT COUNT(*) FROM handovers WHERE order_id = ? AND status = 'PENDING'", [s.orderId])).toBe(1);
  });

  it("báo sự cố: chỉ driver đang giữ đơn PICKED_UP/IN_TRANSIT; tối đa một OPEN; body sai → 400", async () => {
    const [sender, dispatcher, driver, other] = await Promise.all([
      env.createUser("SENDER"),
      env.createUser("DISPATCHER"),
      env.createUser("DRIVER"),
      env.createUser("DRIVER")
    ]);
    const orderId = await env.createOrder(sender);
    expect((await post(dispatcher, `/orders/${orderId}/assign`, { driverId: driver.id })).status).toBe(200);

    const early = await post(driver, `/orders/${orderId}/incidents`, { reason: "Chưa lấy hàng" });
    expectError(early, 409, "STATE_CONFLICT");
    expect(early.body.error.details.currentStatus).toBe("ASSIGNED");

    expect((await post(driver, `/orders/${orderId}/pickup`)).status).toBe(200);
    expectError(await post(other, `/orders/${orderId}/incidents`, { reason: "x" }), 404, "NOT_FOUND");
    expectError(await post(dispatcher, `/orders/${orderId}/incidents`, { reason: "x" }), 403, "FORBIDDEN");
    expectError(await post(driver, `/orders/${orderId}/incidents`, { reason: "" }), 400, "VALIDATION_ERROR");
    expectError(await post(driver, `/orders/${orderId}/incidents`, { reason: "x", extra: 1 }), 400, "VALIDATION_ERROR");
    expectError(await post(driver, `/orders/${orderId}/incidents`, { reason: "x" }, null), 400, "VALIDATION_ERROR");

    expect((await post(driver, `/orders/${orderId}/incidents`, { reason: "Thủng lốp" })).status).toBe(201);
    expectError(
      await post(driver, `/orders/${orderId}/incidents`, { reason: "Lại hỏng" }),
      409,
      "STATE_CONFLICT",
      "INCIDENT_ALREADY_OPEN"
    );
    // Lý do chỉ ở internal_note, không vào public_message.
    const [events] = await env.db.query<RowDataPacket[]>(
      "SELECT public_message, internal_note FROM tracking_events WHERE order_id = ? AND event_type = 'INCIDENT_REPORTED'",
      [orderId]
    );
    expect(events).toHaveLength(1);
    expect(events[0].public_message).not.toContain("Thủng lốp");
    expect(events[0].internal_note).toContain("Thủng lốp");
  });

  it("hủy bàn giao: PENDING → CANCELLED; hủy lại hoặc xác nhận sau đó → 409; incident vẫn OPEN", async () => {
    const s = await inTransitOrder();
    const incidentId = await reportIncident(s);
    const created = await requestHandover(s, incidentId);

    const cancelled = await post(s.dispatcher, `/handovers/${created.id}/cancel`, { reason: "Đổi phương án" });
    expect(cancelled.status).toBe(200);
    expect(contractErrors(cancelled.body, HANDOVER_200)).toEqual([]);
    expect(cancelled.body.data.status).toBe("CANCELLED");

    expectError(
      await post(s.dispatcher, `/handovers/${created.id}/cancel`, { reason: "x" }),
      409,
      "STATE_CONFLICT",
      "HANDOVER_CANCELLED"
    );
    expectError(
      await post(s.driver2, `/handovers/${created.id}/confirm`, { code: created.code }),
      409,
      "STATE_CONFLICT",
      "HANDOVER_CANCELLED"
    );
    expect(await env.count("SELECT COUNT(*) FROM incidents WHERE id = ? AND status = 'OPEN'", [incidentId])).toBe(1);
    expect((await orderState(s.orderId)).currentDriverId).toBe(s.driver1.id);
    expectError(await post(s.dispatcher, `/handovers/${randomUUID()}/cancel`, { reason: "x" }), 404, "NOT_FOUND");
  });

  it("danh sách: query sai → 400", async () => {
    const dispatcher = await env.createUser("DISPATCHER");
    expectError(await get(dispatcher, "/handovers?pageSize=0"), 400, "VALIDATION_ERROR");
    expectError(await get(dispatcher, "/incidents?status=OPEN"), 400, "VALIDATION_ERROR");
  });

  // ---------- log nghiệp vụ ----------
  it("log nghiệp vụ: mỗi thao tác một dòng JSON có requestId/orderId/outcome; không có mã hay lý do", async () => {
    const s = await inTransitOrder();
    const lines: string[] = [];
    const capture = (...args: unknown[]) => {
      if (typeof args[0] === "string") lines.push(args[0]);
    };
    const spies = [
      vi.spyOn(console, "log").mockImplementation(capture),
      vi.spyOn(console, "warn").mockImplementation(capture)
    ];
    const secretReason = "Hỏng xe ở 45 Cộng Hòa, gọi 0987000111";
    let created: Awaited<ReturnType<typeof requestHandover>>;
    let confirmed: request.Response;
    try {
      const incident = await post(s.driver1, `/orders/${s.orderId}/incidents`, { reason: secretReason });
      created = await requestHandover(s, incident.body.data.id);
      await post(s.driver2, `/handovers/${created.id}/confirm`, { code: wrongCode(created.code) });
      confirmed = await post(s.driver2, `/handovers/${created.id}/confirm`, { code: created.code });
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }

    const business = lines.filter((l) => l.includes('"module":"p4"')).map((l) => JSON.parse(l));
    expect(business.map((b) => [b.event, b.outcome, b.level])).toEqual([
      ["incident.report", "ok", "info"],
      ["handover.create", "ok", "info"],
      ["handover.confirm", "rejected", "warn"],
      ["handover.confirm", "ok", "info"]
    ]);
    for (const b of business) {
      // Xác nhận bị từ chối chỉ biết handoverId (từ path); thành công thì có cả orderId từ response.
      if (b.outcome === "rejected") expect(b.handoverId).toBe(created.id);
      else expect(b.orderId).toBe(s.orderId);
      expect(typeof b.durationMs).toBe("number");
      expect(b.requestId).toEqual(expect.any(String));
    }
    expect(business[2]).toMatchObject({ code: "STATE_CONFLICT", reason: "INVALID_CODE", remainingAttempts: 4, httpStatus: 409 });
    expect(business[3]).toMatchObject({ handoverId: created.id, status: "CONFIRMED", actorId: s.driver2.id });
    expect(business[3].requestId).toBe(confirmed.headers["x-request-id"]);

    // Không dòng log nào (kể cả log HTTP chung) chứa mã bàn giao, lý do hay số điện thoại. Mã được tìm dưới dạng
    // giá trị JSON có ngoặc kép, vì 6 chữ số có thể tình cờ nằm trong một UUID ngẫu nhiên.
    for (const line of lines) {
      expect(line).not.toContain(`"${created.code}"`);
      expect(line).not.toContain(`"${wrongCode(created.code)}"`);
      expect(line).not.toContain("0987000111");
      expect(line).not.toContain("Cộng Hòa");
    }
  });

  // ---------- T15 ----------
  it("T15: deliver và xác nhận bàn giao đồng thời (lặp 10 lần) → đúng một bên thắng, dữ liệu nhất quán", async () => {
    const outcomes = { delivered: 0, handedOver: 0 };
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    for (let i = 0; i < 10; i += 1) {
      const s = await inTransitOrder();
      const created = await requestHandover(s, await reportIncident(s));
      const proofId = await env.createProof(s.orderId, s.driver1);

      // Chạy đồng thời. Lần lẻ cho confirm đến trước vài chục ms: confirm giữ khóa order trong lúc so bcrypt,
      // deliver phải chờ khóa. Nhờ vậy cả hai nhánh thắng đều được kiểm tra.
      const confirmFirst = i % 2 === 1;
      const [deliver, confirm] = await Promise.all([
        (confirmFirst ? sleep(25) : Promise.resolve()).then(() =>
          post(s.driver1, `/orders/${s.orderId}/deliver`, { proofId })
        ),
        post(s.driver2, `/handovers/${created.id}/confirm`, { code: created.code })
      ]);
      const state = await expectInvariant(s.orderId);
      const handover = await handoverRow(created.id);

      if (deliver.status === 200) {
        // Deliver thắng: bàn giao bị hủy trong cùng transaction, confirm thấy CANCELLED.
        expectError(confirm, 409, "STATE_CONFLICT", "HANDOVER_CANCELLED");
        expect(state).toMatchObject({ status: "DELIVERED", currentDriverId: null });
        expect(handover.status).toBe("CANCELLED");
        outcomes.delivered += 1;
      } else {
        // Confirm thắng: driver1 mất quyền → deliver 404; đơn vẫn IN_TRANSIT với driver2.
        expect(confirm.status).toBe(200);
        expectError(deliver, 404, "NOT_FOUND");
        expect(state).toMatchObject({ status: "IN_TRANSIT", currentDriverId: s.driver2.id });
        expect(handover.status).toBe("CONFIRMED");
        outcomes.handedOver += 1;
      }
    }
    expect(outcomes.delivered + outcomes.handedOver).toBe(10);
    // Cả hai nhánh đều phải xảy ra, nếu không test không chứng minh được gì về nhánh còn lại.
    expect(outcomes.delivered).toBeGreaterThan(0);
    expect(outcomes.handedOver).toBeGreaterThan(0);
  }, 60_000);
});
