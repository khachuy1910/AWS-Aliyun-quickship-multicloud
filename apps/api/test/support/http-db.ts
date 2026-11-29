/**
 * Dựng app Express thật trên một database MySQL tạm (test-db.ts) để test qua HTTP.
 * config.ts/pool.ts đọc env lúc import, nên env được đặt trước rồi mới import app.
 * Mỗi file test chạy trong worker riêng của vitest nên env/pool không lẫn giữa các file;
 * vì app chỉ khởi tạo một lần mỗi file, mỗi file chỉ gọi createHttpDbEnv MỘT lần.
 */
import { randomBytes } from "node:crypto";
import type { Express } from "express";
import jwt from "jsonwebtoken";
import { createTestDb, type DbUser, type Role, type TestDb } from "./test-db.js";

export type { Role } from "./test-db.js";

export interface TestUser extends DbUser {
  token: string;
}

export interface HttpDbEnv extends Omit<TestDb, "createUser" | "close"> {
  app: Express;
  /** Tạo user mới kèm JWT hợp lệ. */
  createUser(role: Role, isActive?: boolean): Promise<TestUser>;
  /** Token cho user đã có sẵn trong DB (ví dụ user seed). */
  userFor(id: string, role: Role): TestUser;
  close(): Promise<void>;
}

export async function createHttpDbEnv(mysqlUrl: string, prefix: string): Promise<HttpDbEnv> {
  const testDb = await createTestDb(mysqlUrl, prefix);
  const jwtSecret = randomBytes(32).toString("hex");

  const url = new URL(mysqlUrl);
  process.env.DB_HOST = url.hostname;
  process.env.DB_PORT = url.port || "3306";
  process.env.DB_USER = decodeURIComponent(url.username);
  process.env.DB_PASSWORD = decodeURIComponent(url.password);
  process.env.DB_NAME = testDb.dbName;
  process.env.JWT_SECRET = jwtSecret;
  process.env.IDEMPOTENCY_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");
  const { createApiApp } = await import("../../src/app.js");
  const { pool } = await import("../../src/database/pool.js");
  const app = createApiApp({ checkDbReady: async () => true });

  const userFor = (id: string, role: Role): TestUser => ({
    id,
    role,
    token: jwt.sign({ sub: id, role }, jwtSecret, { algorithm: "HS256", expiresIn: 3600 })
  });

  return {
    ...testDb,
    app,
    userFor,
    async createUser(role, isActive = true) {
      const user = await testDb.createUser(role, isActive);
      return userFor(user.id, user.role);
    },
    async close() {
      await pool.end();
      await testDb.close();
    }
  };
}
