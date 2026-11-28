/**
 * Database MySQL tạm cho integration test: tạo từ contracts/schema.sql, xóa khi xong.
 * Dùng trực tiếp cho test ở mức service; `http-db.ts` dựng app Express lên trên lớp này.
 * Chỉ dữ liệu giả (docs/10-test-plan.md: không dùng cloud DB demo).
 */
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { expect } from "vitest";

export const SCHEMA_SQL = readFileSync(new URL("../../../../contracts/schema.sql", import.meta.url), "utf8");

export type Role = "SENDER" | "DRIVER" | "DISPATCHER" | "ADMIN";
export type OrderStatus =
  | "PENDING"
  | "ASSIGNED"
  | "PICKED_UP"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "DELIVERY_FAILED"
  | "RETURNED"
  | "CANCELLED";

export interface DbUser {
  id: string;
  role: Role;
}

export interface OrderState {
  status: OrderStatus;
  currentDriverId: string | null;
  version: number;
  /** driver_id của các assignment đang active (bất biến: tối đa 1). */
  activeDrivers: string[];
  events: number;
}

export interface TestDb {
  db: mysql.Pool;
  dbName: string;
  /** Chạy SQL nhiều câu lệnh (ví dụ file seed) trên database tạm. */
  execSql(sql: string): Promise<void>;
  createUser(role: Role, isActive?: boolean): Promise<DbUser>;
  /**
   * Tạo đơn ở trạng thái bất kỳ (mặc định PENDING). Có driver thì tạo luôn assignment active và
   * current_driver_id tương ứng, giữ bất biến docs/04-data.md.
   */
  createOrder(sender: DbUser, options?: { status?: OrderStatus; driver?: DbUser; assignedBy?: DbUser }): Promise<string>;
  createProof(orderId: string, uploader: DbUser): Promise<string>;
  /** Giá trị cột đầu tiên của dòng đầu tiên, dạng số (dùng cho SELECT COUNT(*)). */
  count(sql: string, params?: unknown[]): Promise<number>;
  orderState(orderId: string): Promise<OrderState>;
  /** Kiểm tra bất biến "tối đa một assignment active và khớp current_driver_id", trả trạng thái đơn. */
  expectInvariant(orderId: string): Promise<OrderState>;
  close(): Promise<void>;
}

export async function createTestDb(mysqlUrl: string, prefix: string): Promise<TestDb> {
  const dbName = `${prefix}_${randomBytes(4).toString("hex")}`;
  const admin = await mysql.createConnection({ uri: mysqlUrl, multipleStatements: true });
  await admin.query(`CREATE DATABASE \`${dbName}\` CHARACTER SET utf8mb4`);
  await admin.query(`USE \`${dbName}\`; ${SCHEMA_SQL}`);
  const db = mysql.createPool({ uri: mysqlUrl, database: dbName, timezone: "Z", connectionLimit: 10 });

  let seq = 0;
  const orderState = async (orderId: string): Promise<OrderState> => {
    const [[order]] = await db.query<RowDataPacket[]>("SELECT status, current_driver_id, version FROM orders WHERE id = ?", [
      orderId
    ]);
    const [active] = await db.query<RowDataPacket[]>(
      "SELECT driver_id FROM assignments WHERE order_id = ? AND ended_at IS NULL",
      [orderId]
    );
    const [[{ n }]] = await db.query<RowDataPacket[]>("SELECT COUNT(*) AS n FROM tracking_events WHERE order_id = ?", [
      orderId
    ]);
    return {
      status: order.status as OrderStatus,
      currentDriverId: order.current_driver_id as string | null,
      version: Number(order.version),
      activeDrivers: active.map((r) => r.driver_id as string),
      events: Number(n)
    };
  };

  return {
    db,
    dbName,
    async execSql(sql) {
      await admin.query(`USE \`${dbName}\`; ${sql}`);
    },
    async createUser(role, isActive = true) {
      const id = randomUUID();
      seq += 1;
      await db.query(
        "INSERT INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at) " +
          "VALUES (?, ?, 'not-a-real-hash', ?, ?, ?, ?, ?)",
        [id, `${role.toLowerCase()}${seq}-${id.slice(0, 8)}@example.test`, `${role} ${seq}`, role, isActive, new Date(), new Date()]
      );
      return { id, role };
    },
    async createOrder(sender, options = {}) {
      const { status = "PENDING", driver, assignedBy = sender } = options;
      const id = randomUUID();
      const now = new Date();
      await db.query(
        "INSERT INTO orders (id, tracking_code, sender_id, current_driver_id, pickup_contact_name, pickup_phone, " +
          "pickup_address, recipient_name, recipient_phone, delivery_address, weight_gram, fee_vnd, note, status, " +
          "version, created_at, updated_at) VALUES (?, ?, ?, ?, 'Người gửi giả', '0900000000', 'Địa chỉ giả 1', " +
          "'Người nhận giả', '0911111111', 'Địa chỉ giả 2', 1200, 25000, NULL, ?, 1, ?, ?)",
        [id, randomBytes(16).toString("base64url"), sender.id, driver?.id ?? null, status, now, now]
      );
      if (driver) {
        await db.query(
          "INSERT INTO assignments (id, order_id, driver_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?, ?)",
          [randomUUID(), id, driver.id, assignedBy.id, now]
        );
      }
      return id;
    },
    async createProof(orderId, uploader) {
      const id = randomUUID();
      await db.query(
        "INSERT INTO delivery_proofs (id, order_id, uploaded_by, object_key, mime_type, size_bytes, sha256, created_at) " +
          "VALUES (?, ?, ?, ?, 'image/jpeg', 1000, ?, ?)",
        [id, orderId, uploader.id, `proofs/${orderId}/${id}.jpg`, "a".repeat(64), new Date()]
      );
      return id;
    },
    async count(sql, params = []) {
      const [[row]] = await db.query<RowDataPacket[]>(sql, params);
      return Number(Object.values(row)[0]);
    },
    orderState,
    async expectInvariant(orderId) {
      const state = await orderState(orderId);
      expect(state.activeDrivers.length).toBeLessThanOrEqual(1);
      expect(state.activeDrivers[0] ?? null).toBe(state.currentDriverId);
      return state;
    },
    async close() {
      await db.end();
      await admin.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
      await admin.end();
    }
  };
}
