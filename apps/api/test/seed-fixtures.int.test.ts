/**
 * Seed dev (database/seeds/0001_seed_dev.sql và database/seed.mjs) phải giữ bất biến dữ liệu và dùng được cho
 * demo J5 (docs/04-data.md: "Có riêng fixture cho handover/failed delivery").
 *
 * Chạy:  TEST_MYSQL_URL=mysql://root:<pass>@127.0.0.1:3307 npx vitest run apps/api/test/seed-fixtures
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import bcrypt from "bcrypt";
import mysql, { type RowDataPacket } from "mysql2/promise";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpDbEnv, type HttpDbEnv } from "./support/http-db.js";

const MYSQL_URL = process.env.TEST_MYSQL_URL;
const SEED_SQL = readFileSync(new URL("../../../database/seeds/0001_seed_dev.sql", import.meta.url), "utf8");
const SCHEMA_SQL = readFileSync(new URL("../../../contracts/schema.sql", import.meta.url), "utf8");

const DISPATCHER = "10000000-0000-0000-0000-000000000002";
const DRIVER_1 = "10000000-0000-0000-0000-000000000005";
const DRIVER_2 = "10000000-0000-0000-0000-000000000006";
const DRIVER_3 = "10000000-0000-0000-0000-000000000007";
const ORDER_INCIDENT = "20000000-0000-0000-0000-000000000009";
const ORDER_HANDOVER = "20000000-0000-0000-0000-000000000010";
const ORDER_HANDOVER_DONE = "20000000-0000-0000-0000-000000000011";

/** Bất biến docs/03-domain.md, docs/04-data.md trên toàn bộ dữ liệu. */
async function invariantViolations(db: mysql.Pool | mysql.Connection): Promise<string[]> {
  const checks: Array<[string, string]> = [
    [
      "current_driver_id khác assignment active",
      `SELECT o.id FROM orders o LEFT JOIN assignments a ON a.order_id = o.id AND a.ended_at IS NULL
       WHERE NOT (o.current_driver_id <=> a.driver_id)`
    ],
    [
      "đơn kết thúc còn người giữ",
      "SELECT id FROM orders WHERE status IN ('DELIVERED','RETURNED','CANCELLED') AND current_driver_id IS NOT NULL"
    ],
    [
      "đơn đã giao/đang giao không có người giữ",
      "SELECT id FROM orders WHERE status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT','DELIVERY_FAILED') AND current_driver_id IS NULL"
    ],
    [
      "incident OPEN trên đơn không ở PICKED_UP/IN_TRANSIT/DELIVERY_FAILED",
      `SELECT i.id FROM incidents i JOIN orders o ON o.id = i.order_id
       WHERE i.status = 'OPEN' AND o.status NOT IN ('PICKED_UP','IN_TRANSIT','DELIVERY_FAILED')`
    ],
    [
      "handover PENDING (mã một lần không thể seed)",
      "SELECT id FROM handovers WHERE status = 'PENDING'"
    ],
    [
      "handover CONFIRMED nhưng người nhận không giữ đơn",
      `SELECT h.id FROM handovers h JOIN orders o ON o.id = h.order_id
       WHERE h.status = 'CONFIRMED' AND NOT (o.current_driver_id <=> h.to_driver_id)`
    ],
    ["code_hash không phải bcrypt", "SELECT id FROM handovers WHERE code_hash NOT LIKE '$2_$%' OR CHAR_LENGTH(code_hash) <> 60"]
  ];
  const violations: string[] = [];
  for (const [name, sql] of checks) {
    const [rows] = await db.query<RowDataPacket[]>(sql);
    for (const r of rows) violations.push(`${name}: ${r.id}`);
  }
  return violations;
}

describe.skipIf(!MYSQL_URL)("seed dev — bất biến và fixture bàn giao", () => {
  let env: HttpDbEnv;

  beforeAll(async () => {
    env = await createHttpDbEnv(MYSQL_URL as string, "qs_seed_sql");
    await env.execSql(SEED_SQL);
  }, 60_000);

  afterAll(async () => {
    await env?.close();
  });

  it("seeds/0001_seed_dev.sql: không vi phạm bất biến", async () => {
    expect(await invariantViolations(env.db)).toEqual([]);
    expect(await env.count("SELECT COUNT(*) FROM orders")).toBe(12);
  });

  it("đơn #11: driver2 giữ đơn sau bàn giao, driver1 không còn thấy đơn", async () => {
    const driver1 = env.userFor(DRIVER_1, "DRIVER");
    const driver2 = env.userFor(DRIVER_2, "DRIVER");
    const asDriver1 = await request(env.app)
      .get(`/api/v1/orders/${ORDER_HANDOVER_DONE}`)
      .set("Authorization", `Bearer ${driver1.token}`);
    expect(asDriver1.status).toBe(404);
    const asDriver2 = await request(env.app)
      .get(`/api/v1/orders/${ORDER_HANDOVER_DONE}`)
      .set("Authorization", `Bearer ${driver2.token}`);
    expect(asDriver2.status).toBe(200);
    const list = await request(env.app).get("/api/v1/handovers").set("Authorization", `Bearer ${driver2.token}`);
    expect(list.body.data.find((h: { orderId: string }) => h.orderId === ORDER_HANDOVER_DONE)?.status).toBe("CONFIRMED");
  });

  it("demo J5 trên seed: điều phối tạo bàn giao cho đơn #09 và #10, tài xế nhận xác nhận được", async () => {
    const dispatcher = env.userFor(DISPATCHER, "DISPATCHER");
    const incidents = await request(env.app).get("/api/v1/incidents").set("Authorization", `Bearer ${dispatcher.token}`);
    expect(incidents.status).toBe(200);
    const openByOrder = new Map<string, string>(
      incidents.body.data
        .filter((i: { status: string }) => i.status === "OPEN")
        .map((i: { orderId: string; id: string }) => [i.orderId, i.id])
    );
    expect([...openByOrder.keys()].sort()).toEqual([ORDER_INCIDENT, ORDER_HANDOVER].sort());

    for (const [orderId, toDriver] of [
      [ORDER_INCIDENT, DRIVER_2],
      [ORDER_HANDOVER, DRIVER_3]
    ] as const) {
      const created = await request(env.app)
        .post("/api/v1/handovers")
        .set("Authorization", `Bearer ${dispatcher.token}`)
        .set("Idempotency-Key", randomUUID())
        .send({ incidentId: openByOrder.get(orderId), toDriverId: toDriver });
      expect(created.status, JSON.stringify(created.body)).toBe(201);

      const receiver = env.userFor(toDriver, "DRIVER");
      const confirmed = await request(env.app)
        .post(`/api/v1/handovers/${created.body.data.handover.id}/confirm`)
        .set("Authorization", `Bearer ${receiver.token}`)
        .set("Idempotency-Key", randomUUID())
        .send({ code: created.body.data.confirmationCode });
      expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    }
    expect(await invariantViolations(env.db)).toEqual([]);
  });
});

// seed.mjs không cần app: database riêng, không dùng createHttpDbEnv (app/pool chỉ khởi tạo một lần mỗi file).
describe.skipIf(!MYSQL_URL)("seed dev — database/seed.mjs", () => {
  const dbName = `qs_seed_mjs_${randomUUID().slice(0, 8)}`;
  let admin: mysql.Connection;
  let conn: mysql.Connection;

  beforeAll(async () => {
    admin = await mysql.createConnection({ uri: MYSQL_URL, multipleStatements: true });
    await admin.query(`CREATE DATABASE \`${dbName}\` CHARACTER SET utf8mb4; USE \`${dbName}\`; ${SCHEMA_SQL}`);
    conn = await mysql.createConnection({ uri: MYSQL_URL, database: dbName, timezone: "Z" });
  }, 60_000);

  afterAll(async () => {
    await conn?.end();
    await admin?.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
    await admin?.end();
  });

  it("chạy hai lần vẫn không vi phạm bất biến và cùng fixture với file SQL", async () => {
    const { runSeeds } = await import("../../../database/seed.mjs");
    const saved = process.env.DEMO_PASSWORD;
    process.env.DEMO_PASSWORD = "Demo-Pass-2026"; // seed.mjs bắt buộc DEMO_PASSWORD (fix/p3-migrate-seed)
    try {
      await runSeeds(conn, bcrypt);
      await runSeeds(conn, bcrypt);
    } finally {
      if (saved === undefined) delete process.env.DEMO_PASSWORD;
      else process.env.DEMO_PASSWORD = saved;
    }
    expect(await invariantViolations(conn)).toEqual([]);
    const [handovers] = await conn.query<RowDataPacket[]>("SELECT id, status FROM handovers ORDER BY id");
    expect(handovers.map((h) => [h.id, h.status])).toEqual([
      ["40000000-0000-0000-0000-000000000001", "EXPIRED"],
      ["40000000-0000-0000-0000-000000000002", "CONFIRMED"]
    ]);
    const [[{ n }]] = await conn.query<RowDataPacket[]>("SELECT COUNT(*) AS n FROM incidents WHERE status = 'OPEN'");
    expect(Number(n)).toBe(2);
  }, 60_000);
});
