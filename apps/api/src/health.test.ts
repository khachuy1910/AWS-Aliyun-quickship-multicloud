import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApiApp } from "./app.js";

describe("API Bootstrap Health & Contract", () => {
  it("GET /health/live trả 200 đúng schema OpenAPI và có X-Request-Id", async () => {
    const app = createApiApp({ checkDbReady: async () => true });
    const res = await request(app).get("/health/live");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: "ok" } });
    expect(res.headers["x-request-id"]).toBeTruthy();
  });

  it("GET /health/ready trả 503 DEPENDENCY_UNAVAILABLE khi DB chưa sẵn sàng", async () => {
    const app = createApiApp({ checkDbReady: async () => false });
    const res = await request(app).get("/health/ready");
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("DEPENDENCY_UNAVAILABLE");
    expect(res.body.error.requestId).toBe(res.headers["x-request-id"]);
  });
});