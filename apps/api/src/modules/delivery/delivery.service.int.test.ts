/**
 * QS-08 (P4) — Integration test với MySQL 8.4 thật (docs/10-test-plan.md: không dùng cloud DB demo).
 *
 * Chạy:  TEST_MYSQL_URL=mysql://root:<pass>@127.0.0.1:3307 npx vitest run apps/api/src/modules/delivery
 * Mỗi lần chạy tạo database riêng từ contracts/schema.sql rồi xóa. Không có TEST_MYSQL_URL thì cả
 * file bị SKIP (báo skipped, không báo pass).
 */
import { randomUUID } from "node:crypto";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OPENAPI, contractErrors, type Schema } from "../../../test/support/openapi-contract.js";
import { createTestDb, type TestDb } from "../../../test/support/test-db.js";
import { listActiveDrivers } from "../assignments/drivers.service.js";
import { DeliveryError } from "./delivery-error.js";
import { applyDeliveryAction, type Actor, type DeliveryActionInput } from "./delivery.service.js";
import type { OrderStatus, UserRole } from "./state-machine.js";

const MYSQL_URL = process.env.TEST_MYSQL_URL;

const ORDER_SCHEMA: Schema = { $ref: "#/components/schemas/Order" };
const DRIVERS_200_SCHEMA = (
  OPENAPI.paths["/api/v1/drivers"].get as { responses: Record<string, { content: Record<string, { schema: Schema }> }> }
).responses["200"].content["application/json"].schema;

describe("bộ kiểm tra contract (tự kiểm)", () => {
  it("phát hiện thiếu field, field lạ, sai enum, sai format", () => {
    const errs = contractErrors({ id: "x", status: "LOST", extra: 1 }, ORDER_SCHEMA);
    expect(errs).toEqual(
      expect.arrayContaining([
        "$.id: sai format uuid",
        "$.status: ngoài enum",
        "$.extra: field ngoài contract",
        "$.trackingCode: thiếu field bắt buộc"
      ])
    );
  });
});

describe.skipIf(!MYSQL_URL)("QS-08 delivery service — MySQL thật", () => {
  let t: TestDb;
  let pool: Pool;

  beforeAll(async () => {
    t = await createTestDb(MYSQL_URL as string, "qs_p4_test");
    pool = t.db;
  }, 60_000);

  afterAll(async () => {
    await t?.close();
  });

  // ---------- fixtures (dữ liệu giả), dùng helper chung test/support/test-db.ts ----------
  const createUser = (role: UserRole, isActive = true): Promise<Actor> => t.createUser(role, isActive);
  /** Tạo đơn ở trạng thái bất kỳ; có driver thì tạo assignment active tương ứng (giữ bất biến). */
  const createOrder = (sender: Actor, status: OrderStatus = "PENDING", driver?: Actor): Promise<string> =>
    t.createOrder(sender, { status, driver, assignedBy: dispatcher });
  const createProof = (orderId: string, uploader: Actor): Promise<string> => t.createProof(orderId, uploader);
  const snapshot = (orderId: string) => t.orderState(orderId);
  /** Bất biến docs/04-data.md: tối đa một assignment active và khớp current_driver_id. */
  const expectInvariant = (orderId: string) => t.expectInvariant(orderId);

  /** Chạy service trong transaction như helper của P3 sẽ làm: lỗi thì rollback. */
  async function run(actor: Actor, orderId: string, input: DeliveryActionInput) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await applyDeliveryAction(conn, actor, orderId, input);
      await conn.commit();
      // Mọi response thành công phải khớp schema Order của contract.
      expect(contractErrors({ data: result }, {
        type: "object", additionalProperties: false, required: ["data"], properties: { data: ORDER_SCHEMA }
      })).toEqual([]);
      return result;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  const errorWith = (code: string, reason?: string) =>
    expect.objectContaining({ code, ...(reason ? { details: expect.objectContaining({ reason }) } : {}) });

  let dispatcher: Actor;
  let sender: Actor;
  beforeAll(async () => {
    dispatcher = await createUser("DISPATCHER");
    sender = await createUser("SENDER");
  });

  // ---------- J2: luồng chính ----------
  it("J2: assign → pickup → start → deliver; đóng assignment, xóa current driver, ghi 4 event", async () => {
    const driver = await createUser("DRIVER");
    const orderId = await createOrder(sender);

    const assigned = await run(dispatcher, orderId, { action: "assign", body: { driverId: driver.id } });
    expect(assigned).toMatchObject({ status: "ASSIGNED", currentDriverId: driver.id, version: 2 });
    await run(driver, orderId, { action: "pickup" });
    await run(driver, orderId, { action: "start-delivery" });
    const proofId = await createProof(orderId, driver);
    const delivered = await run(driver, orderId, { action: "deliver", body: { proofId } });

    expect(delivered).toMatchObject({ status: "DELIVERED", currentDriverId: null, version: 5 });
    expect(delivered).not.toHaveProperty("note");
    expect(await snapshot(orderId)).toMatchObject({ status: "DELIVERED", currentDriverId: null, version: 5, events: 4 });
    await expectInvariant(orderId);

    const [events] = await pool.query<RowDataPacket[]>(
      "SELECT event_type, order_status, actor_id FROM tracking_events WHERE order_id = ? ORDER BY created_at, id",
      [orderId]
    );
    expect(events.map((e) => e.event_type).sort()).toEqual(
      ["DELIVERY_STARTED", "ORDER_ASSIGNED", "ORDER_DELIVERED", "ORDER_PICKED_UP"]
    );
    const [[ended]] = await pool.query<RowDataPacket[]>(
      "SELECT end_reason FROM assignments WHERE order_id = ?",
      [orderId]
    );
    expect(ended.end_reason).toBe("DELIVERED");
  });

  // ---------- J4: giao thất bại ----------
  it("J4: fail → retry giữ cùng driver; reason chỉ ở internal_note, không vào public_message", async () => {
    const driver = await createUser("DRIVER");
    const orderId = await createOrder(sender, "IN_TRANSIT", driver);
    const reason = "Người nhận vắng nhà, số 0912345678";

    const failed = await run(driver, orderId, { action: "fail-delivery", body: { reason } });
    expect(failed).toMatchObject({ status: "DELIVERY_FAILED", currentDriverId: driver.id });
    const retried = await run(dispatcher, orderId, { action: "retry-delivery", body: { reason: "Hẹn giao lại" } });
    expect(retried).toMatchObject({ status: "IN_TRANSIT", currentDriverId: driver.id });
    await expectInvariant(orderId);

    const [[ev]] = await pool.query<RowDataPacket[]>(
      "SELECT public_message, internal_note FROM tracking_events WHERE order_id = ? AND event_type = 'DELIVERY_FAILED'",
      [orderId]
    );
    expect(ev.internal_note).toBe(reason);
    expect(ev.public_message).not.toContain("0912345678");
  });

  it("J4: fail → return đóng assignment, current driver NULL", async () => {
    const driver = await createUser("DRIVER");
    const orderId = await createOrder(sender, "DELIVERY_FAILED", driver);
    const returned = await run(dispatcher, orderId, { action: "return", body: { reason: "Đã trả hàng" } });
    expect(returned).toMatchObject({ status: "RETURNED", currentDriverId: null });
    await expectInvariant(orderId);
  });

  // ---------- T05: quyền ----------
  it("T05: driver chưa được giao → 404, DB không đổi", async () => {
    const driver = await createUser("DRIVER");
    const other = await createUser("DRIVER");
    const orderId = await createOrder(sender, "ASSIGNED", driver);
    const before = await snapshot(orderId);

    await expect(run(other, orderId, { action: "pickup" })).rejects.toEqual(errorWith("NOT_FOUND"));
    expect(await snapshot(orderId)).toEqual(before);
  });

  it("T05: sai role → 403 (sender pickup, driver assign)", async () => {
    const driver = await createUser("DRIVER");
    const orderId = await createOrder(sender, "ASSIGNED", driver);
    const before = await snapshot(orderId);

    await expect(run(sender, orderId, { action: "pickup" })).rejects.toMatchObject({ code: "FORBIDDEN", httpStatus: 403 });
    await expect(
      run(driver, orderId, { action: "assign", body: { driverId: driver.id } })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await snapshot(orderId)).toEqual(before);
  });

  it("driver không được giao không biết được trạng thái: đơn đã DELIVERED vẫn trả 404", async () => {
    const outsider = await createUser("DRIVER");
    const orderId = await createOrder(sender, "DELIVERED");
    await expect(run(outsider, orderId, { action: "pickup" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("đơn không tồn tại → 404", async () => {
    await expect(
      run(dispatcher, randomUUID(), { action: "assign", body: { driverId: randomUUID() } })
    ).rejects.toMatchObject({ code: "NOT_FOUND", httpStatus: 404 });
  });

  // ---------- T06: đồng thời ----------
  it("T06: hai dispatcher assign cùng lúc → đúng một thành công, còn lại 409", async () => {
    const d1 = await createUser("DRIVER");
    const d2 = await createUser("DRIVER");
    const dispatcher2 = await createUser("DISPATCHER");
    const orderId = await createOrder(sender);

    const results = await Promise.allSettled([
      run(dispatcher, orderId, { action: "assign", body: { driverId: d1.id } }),
      run(dispatcher2, orderId, { action: "assign", body: { driverId: d2.id } })
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0].reason).toBeInstanceOf(DeliveryError);
    expect(failed[0].reason).toMatchObject({ code: "STATE_CONFLICT", httpStatus: 409 });

    const s = await snapshot(orderId);
    expect(s).toMatchObject({ status: "ASSIGNED", version: 2, events: 1 });
    expect(s.activeDrivers).toHaveLength(1);
    await expectInvariant(orderId);
  });

  it("driver bấm pickup hai lần cùng lúc → một lần thành công, lần còn lại 409", async () => {
    const driver = await createUser("DRIVER");
    const orderId = await createOrder(sender, "ASSIGNED", driver);
    const results = await Promise.allSettled([
      run(driver, orderId, { action: "pickup" }),
      run(driver, orderId, { action: "pickup" })
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await snapshot(orderId)).toMatchObject({ status: "PICKED_UP", version: 2, events: 1 });
  });

  // ---------- T07: nhảy cóc ----------
  it("T07: pickup rồi deliver thẳng → 409, DB không đổi", async () => {
    const driver = await createUser("DRIVER");
    const orderId = await createOrder(sender, "ASSIGNED", driver);
    await run(driver, orderId, { action: "pickup" });
    const proofId = await createProof(orderId, driver);
    const before = await snapshot(orderId);

    await expect(run(driver, orderId, { action: "deliver", body: { proofId } })).rejects.toMatchObject({
      code: "STATE_CONFLICT",
      details: { currentStatus: "PICKED_UP", expectedStatus: "IN_TRANSIT" }
    });
    expect(await snapshot(orderId)).toEqual(before);
  });

  it("gửi lại thao tác đã thành công (không qua idempotency) → 409", async () => {
    const driver = await createUser("DRIVER");
    const orderId = await createOrder(sender, "ASSIGNED", driver);
    await run(driver, orderId, { action: "pickup" });
    await expect(run(driver, orderId, { action: "pickup" })).rejects.toMatchObject({ code: "STATE_CONFLICT" });
  });

  // ---------- T08: proof ----------
  it("T08: proof thuộc đơn khác → 409 PROOF_NOT_FOR_ORDER, không DELIVERED", async () => {
    const driver = await createUser("DRIVER");
    const orderId = await createOrder(sender, "IN_TRANSIT", driver);
    const otherOrder = await createOrder(sender, "IN_TRANSIT", await createUser("DRIVER"));
    const foreignProof = await createProof(otherOrder, driver);
    const before = await snapshot(orderId);

    await expect(
      run(driver, orderId, { action: "deliver", body: { proofId: foreignProof } })
    ).rejects.toEqual(errorWith("STATE_CONFLICT", "PROOF_NOT_FOR_ORDER"));
    await expect(
      run(driver, orderId, { action: "deliver", body: { proofId: randomUUID() } })
    ).rejects.toEqual(errorWith("STATE_CONFLICT", "PROOF_NOT_FOR_ORDER"));
    expect(await snapshot(orderId)).toEqual(before);
  });

  // ---------- assign / reassign ----------
  it("assign cho driver bị vô hiệu hoặc không phải DRIVER → 409 DRIVER_NOT_AVAILABLE", async () => {
    const disabled = await createUser("DRIVER", false);
    const orderId = await createOrder(sender);
    await expect(
      run(dispatcher, orderId, { action: "assign", body: { driverId: disabled.id } })
    ).rejects.toEqual(errorWith("STATE_CONFLICT", "DRIVER_NOT_AVAILABLE"));
    await expect(
      run(dispatcher, orderId, { action: "assign", body: { driverId: sender.id } })
    ).rejects.toEqual(errorWith("STATE_CONFLICT", "DRIVER_NOT_AVAILABLE"));
    expect(await snapshot(orderId)).toMatchObject({ status: "PENDING", version: 1, events: 0 });
  });

  it("reassign: đổi driver, đóng assignment cũ; driver cũ mất quyền (404)", async () => {
    const oldDriver = await createUser("DRIVER");
    const newDriver = await createUser("DRIVER");
    const orderId = await createOrder(sender, "ASSIGNED", oldDriver);

    const result = await run(dispatcher, orderId, { action: "reassign", body: { driverId: newDriver.id } });
    expect(result).toMatchObject({ status: "ASSIGNED", currentDriverId: newDriver.id, version: 2 });
    await expectInvariant(orderId);

    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT driver_id, end_reason FROM assignments WHERE order_id = ? AND ended_at IS NOT NULL",
      [orderId]
    );
    expect(rows).toEqual([expect.objectContaining({ driver_id: oldDriver.id, end_reason: "REASSIGNED" })]);
    await expect(run(oldDriver, orderId, { action: "pickup" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(run(newDriver, orderId, { action: "pickup" })).resolves.toMatchObject({ status: "PICKED_UP" });
  });

  it("reassign về chính driver hiện tại (khác hoa thường) → 409 SAME_DRIVER", async () => {
    const driver = await createUser("DRIVER");
    const orderId = await createOrder(sender, "ASSIGNED", driver);
    await expect(
      run(dispatcher, orderId, { action: "reassign", body: { driverId: driver.id.toUpperCase() } })
    ).rejects.toEqual(errorWith("STATE_CONFLICT", "SAME_DRIVER"));
  });

  it("reassign sau khi đã lấy hàng → 409 (phải dùng handover)", async () => {
    const driver = await createUser("DRIVER");
    const orderId = await createOrder(sender, "PICKED_UP", driver);
    await expect(
      run(dispatcher, orderId, { action: "reassign", body: { driverId: (await createUser("DRIVER")).id } })
    ).rejects.toMatchObject({ code: "STATE_CONFLICT" });
  });

  // ---------- race với handover ----------
  async function createIncidentAndHandover(orderId: string, from: Actor, expiresAt: Date) {
    const incidentId = randomUUID();
    const handoverId = randomUUID();
    const to = await createUser("DRIVER");
    await pool.query(
      "INSERT INTO incidents (id, order_id, reported_by, reason, status, created_at) VALUES (?, ?, ?, 'Hỏng xe', 'OPEN', ?)",
      [incidentId, orderId, from.id, new Date()]
    );
    await pool.query(
      "INSERT INTO handovers (id, order_id, incident_id, from_driver_id, to_driver_id, created_by, code_hash, status, expires_at, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, 'not-a-real-hash', 'PENDING', ?, ?)",
      [handoverId, orderId, incidentId, from.id, to.id, dispatcher.id, expiresAt, new Date()]
    );
    return { incidentId, handoverId };
  }

  it("deliver khi có handover PENDING: hủy handover + resolve incident cùng transaction", async () => {
    const driver = await createUser("DRIVER");
    const orderId = await createOrder(sender, "IN_TRANSIT", driver);
    const { incidentId, handoverId } = await createIncidentAndHandover(orderId, driver, new Date(Date.now() + 15 * 60_000));
    const proofId = await createProof(orderId, driver);

    await run(driver, orderId, { action: "deliver", body: { proofId } });

    const [[h]] = await pool.query<RowDataPacket[]>("SELECT status FROM handovers WHERE id = ?", [handoverId]);
    const [[i]] = await pool.query<RowDataPacket[]>("SELECT status, resolved_at FROM incidents WHERE id = ?", [incidentId]);
    expect(h.status).toBe("CANCELLED");
    expect(i.status).toBe("RESOLVED");
    expect(i.resolved_at).not.toBeNull();
  });

  it("return khi handover PENDING đã quá hạn: đánh dấu EXPIRED (xử lý hết hạn trước)", async () => {
    const driver = await createUser("DRIVER");
    const orderId = await createOrder(sender, "DELIVERY_FAILED", driver);
    const { handoverId } = await createIncidentAndHandover(orderId, driver, new Date(Date.now() - 60_000));

    await run(dispatcher, orderId, { action: "return", body: { reason: "Đã trả hàng" } });
    const [[h]] = await pool.query<RowDataPacket[]>("SELECT status FROM handovers WHERE id = ?", [handoverId]);
    expect(h.status).toBe("EXPIRED");
  });

  it("reason 500 emoji + ghi chú handover: giữ đủ ghi chú (cách cắt UTF-16 cũ làm mất ghi chú handover)", async () => {
    const driver = await createUser("DRIVER");
    const orderId = await createOrder(sender, "DELIVERY_FAILED", driver);
    await createIncidentAndHandover(orderId, driver, new Date(Date.now() + 15 * 60_000));
    const reason = "😀".repeat(500);

    await run(dispatcher, orderId, { action: "return", body: { reason } });
    const [[ev]] = await pool.query<RowDataPacket[]>(
      "SELECT internal_note FROM tracking_events WHERE order_id = ? AND event_type = 'ORDER_RETURNED'",
      [orderId]
    );
    // 500 emoji = 1000 đơn vị UTF-16: .slice(0, 1000) cũ cắt đúng sau reason, mất phần ghi chú handover.
    expect(ev.internal_note).toBe(`${reason}; Đóng 1 handover PENDING, resolve 1 incident OPEN`);
  });

  it("fail-delivery giữ nguyên handover PENDING và incident OPEN", async () => {
    const driver = await createUser("DRIVER");
    const orderId = await createOrder(sender, "IN_TRANSIT", driver);
    const { handoverId } = await createIncidentAndHandover(orderId, driver, new Date(Date.now() + 15 * 60_000));
    await run(driver, orderId, { action: "fail-delivery", body: { reason: "Hỏng xe giữa đường" } });
    const [[h]] = await pool.query<RowDataPacket[]>("SELECT status FROM handovers WHERE id = ?", [handoverId]);
    expect(h.status).toBe("PENDING");
  });

  // ---------- GET /drivers ----------
  it("listActiveDrivers: chỉ DRIVER active, có phân trang và total", async () => {
    const isolated = await createTestDb(MYSQL_URL as string, "qs_p4_drivers");
    const p = isolated.db;
    try {
      const insert = (role: UserRole, active: boolean, i: number) =>
        p.query(
          "INSERT INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at) VALUES (?, ?, 'x', ?, ?, ?, ?, ?)",
          [randomUUID(), `u${i}@example.test`, `User ${i}`, role, active, new Date(Date.now() + i), new Date()]
        );
      for (let i = 0; i < 3; i++) await insert("DRIVER", true, i);
      await insert("DRIVER", false, 10);
      await insert("DISPATCHER", true, 11);

      const page1 = await listActiveDrivers(p, { page: 1, pageSize: 2 });
      expect(contractErrors(page1, DRIVERS_200_SCHEMA)).toEqual([]);
      expect(page1.meta).toEqual({ page: 1, pageSize: 2, total: 3 });
      expect(page1.data).toHaveLength(2);
      expect(page1.data[0]).toEqual({ id: expect.any(String), email: "u2@example.test", displayName: "User 2", role: "DRIVER", isActive: true });
      expect(page1.data[0]).not.toHaveProperty("passwordHash");
      const page2 = await listActiveDrivers(p, { page: 2, pageSize: 2 });
      expect(page2.data.map((d) => d.email)).toEqual(["u0@example.test"]);
    } finally {
      await isolated.close();
    }
  });
});
