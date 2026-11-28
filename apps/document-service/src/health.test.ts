import { describe, it, expect } from "vitest";
import request from "supertest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDocumentApp, defaultCheckStorageReady } from "./app.js";

describe("Document Service Bootstrap Health & Contract", () => {
  it("GET /health/live trả 200 đúng schema OpenAPI và có X-Request-Id", async () => {
    const app = createDocumentApp({ checkStorageReady: async () => true });
    const res = await request(app).get("/health/live");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: "ok" } });
    expect(res.headers["x-request-id"]).toBeTruthy();
  });

  it("GET /health/ready trả 200 khi storage đã sẵn sàng", async () => {
    const app = createDocumentApp({ checkStorageReady: async () => true });
    const res = await request(app).get("/health/ready");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: "ok" } });
  });

  it("GET /health/ready trả 503 DEPENDENCY_UNAVAILABLE khi storage chưa sẵn sàng và không lộ config", async () => {
    const app = createDocumentApp({ checkStorageReady: async () => false });
    const res = await request(app).get("/health/ready");

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("DEPENDENCY_UNAVAILABLE");
    expect(res.body.error.requestId).toBe(res.headers["x-request-id"]);
    expect(JSON.stringify(res.body)).not.toContain("OSS_");
  });

  it("defaultCheckStorageReady kiểm tra đúng cấu hình local và oss", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "quickship-doc-test-"));
    try {
      await expect(
        defaultCheckStorageReady({ FILE_STORAGE: "local", LOCAL_STORAGE_DIR: tempDir })
      ).resolves.toBe(true);

      await expect(
        defaultCheckStorageReady({ FILE_STORAGE: "local", LOCAL_STORAGE_DIR: "" })
      ).resolves.toBe(false);

      await expect(
        defaultCheckStorageReady({
          FILE_STORAGE: "oss",
          OSS_REGION: "oss-ap-southeast-1",
          OSS_ENDPOINT: "https://oss-ap-southeast-1.aliyuncs.com",
          OSS_BUCKET: "quickship-demo",
          OSS_ACCESS_KEY_ID: "test-id",
          OSS_ACCESS_KEY_SECRET: "test-secret"
        })
      ).resolves.toBe(true);

      await expect(
        defaultCheckStorageReady({
          FILE_STORAGE: "oss",
          OSS_REGION: "oss-ap-southeast-1"
        })
      ).resolves.toBe(false);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});