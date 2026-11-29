/**
 * Timeline nội bộ và tra cứu công khai trả đúng PublicEvent của OpenAPI và không lộ internal_note/actorId.
 * internal_note chứa lý do giao thất bại/sự cố do P4 ghi (docs/03-domain.md: không lộ PII).
 *
 * Chạy:  TEST_MYSQL_URL=mysql://root:<pass>@127.0.0.1:3307 npx vitest run apps/api/src/modules/orders
 */
import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractErrors, responseSchema } from "../../../test/support/openapi-contract.js";
import { createHttpDbEnv, type HttpDbEnv, type TestUser } from "../../../test/support/http-db.js";

const MYSQL_URL = process.env.TEST_MYSQL_URL;
const TIMELINE_200 = responseSchema("/api/v1/orders/{orderId}/timeline", "get", "200");
const TRACKING_200 = responseSchema("/api/v1/tracking/{trackingCode}", "get", "200");
const SECRET_REASON = "Người nhận 0912345678 không nghe máy, nhà số 7 ngõ 12";
const SECRET_INCIDENT = "Hỏng xe ở 45 Cộng Hòa, gọi 0987000111";

describe.skipIf(!MYSQL_URL)("PublicEvent ở timeline và tracking — MySQL thật", () => {
  let env: HttpDbEnv;

  beforeAll(async () => {
    env = await createHttpDbEnv(MYSQL_URL as string, "qs_public_event");
  }, 60_000);

  afterAll(async () => {
    await env?.close();
  });

  const post = (user: TestUser, path: string, body?: object) =>
    request(env.app)
      .post(`/api/v1${path}`)
      .set("Authorization", `Bearer ${user.token}`)
      .set("Idempotency-Key", randomUUID())
      .send(body);

  it("timeline cho mọi role và tracking công khai: đúng contract, không có ghi chú nội bộ", async () => {
    const [sender, dispatcher, driver] = await Promise.all([
      env.createUser("SENDER"),
      env.createUser("DISPATCHER"),
      env.createUser("DRIVER")
    ]);
    const orderId = await env.createOrder(sender);
    expect((await post(dispatcher, `/orders/${orderId}/assign`, { driverId: driver.id })).status).toBe(200);
    expect((await post(driver, `/orders/${orderId}/pickup`)).status).toBe(200);
    expect((await post(driver, `/orders/${orderId}/incidents`, { reason: SECRET_INCIDENT })).status).toBe(201);
    expect((await post(driver, `/orders/${orderId}/start-delivery`)).status).toBe(200);
    expect((await post(driver, `/orders/${orderId}/fail-delivery`, { reason: SECRET_REASON })).status).toBe(200);

    // Dữ liệu nhạy cảm có trong DB (internal_note) …
    const [[{ n }]] = await env.db.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS n FROM tracking_events WHERE order_id = ? AND internal_note LIKE '%0912345678%'",
      [orderId]
    );
    expect(Number(n)).toBe(1);

    // … nhưng không bao giờ ra khỏi API.
    for (const user of [sender, dispatcher, driver]) {
      const res = await request(env.app)
        .get(`/api/v1/orders/${orderId}/timeline`)
        .set("Authorization", `Bearer ${user.token}`);
      expect(res.status).toBe(200);
      expect(contractErrors(res.body, TIMELINE_200)).toEqual([]);
      expect(res.body.data.events.map((e: { type: string }) => e.type)).toEqual([
        "ORDER_ASSIGNED",
        "ORDER_PICKED_UP",
        "INCIDENT_REPORTED",
        "DELIVERY_STARTED",
        "DELIVERY_FAILED"
      ]);
      expect(res.body.data.events.every((e: { message: string }) => e.message.length > 0)).toBe(true);
      const raw = JSON.stringify(res.body);
      for (const leaked of ["0912345678", "0987000111", "internalNote", "actorId", driver.id]) {
        expect(raw).not.toContain(leaked);
      }
    }

    const [[order]] = await env.db.query<RowDataPacket[]>("SELECT tracking_code FROM orders WHERE id = ?", [orderId]);
    const tracking = await request(env.app).get(`/api/v1/tracking/${order.tracking_code}`);
    expect(tracking.status).toBe(200);
    expect(contractErrors(tracking.body, TRACKING_200)).toEqual([]);
    expect(tracking.body.data).toMatchObject({ trackingCode: order.tracking_code, status: "DELIVERY_FAILED" });
    expect(tracking.body.data.events.at(-1)).toMatchObject({ type: "DELIVERY_FAILED", status: "DELIVERY_FAILED" });
    expect(JSON.stringify(tracking.body)).not.toContain("0912345678");
  });
});
