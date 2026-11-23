import mysql from "mysql2/promise";
import { createApiApp } from "./app.js";

const port = Number(process.env.PORT ?? 3000);

const pool = mysql.createPool({
  host: process.env.DB_HOST ?? "127.0.0.1",
  port: Number(process.env.DB_PORT ?? 3306),
  database: process.env.DB_NAME ?? "quickship",
  user: process.env.DB_USER ?? "quickship",
  password: process.env.DB_PASSWORD ?? "",
  timezone: "Z",
  waitForConnections: true,
  connectionLimit: 10
});

const app = createApiApp({
  corsOrigin: process.env.CORS_ORIGIN,
  checkDbReady: async () => {
    try {
      await pool.query("SELECT 1");
      return true;
    } catch {
      return false;
    }
  }
});

const server = app.listen(port, "0.0.0.0", () => {
  console.log(
    JSON.stringify({
      level: "info",
      service: "api",
      message: "API server listening",
      port
    })
  );
});

async function shutdown(signal: string): Promise<void> {
  console.log(
    JSON.stringify({
      level: "info",
      service: "api",
      message: "Shutting down API server",
      signal
    })
  );
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));