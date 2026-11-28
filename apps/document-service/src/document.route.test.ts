
import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach
} from "vitest";

import request from "supertest";
import type { Express } from "express";

import {
  mkdtemp,
  rm
} from "node:fs/promises";

import { join } from "node:path";
import { tmpdir } from "node:os";

import { createDocumentApp } from "./app.js";

import {
  LocalDocumentStorage
} from "./local-storage.js";

import {
  DocumentService
} from "./document.service.js";

import {
  computePayloadHash,
  sha256Hex
} from "./payload-hash.js";

import type {
  DocumentSnapshot
} from "./document.schema.js";

const token = "test-service-token";

const publicAppUrl = "https://example.com";

const endpoint = "/internal/v1/documents";

const jobId =
  "550e8400-e29b-41d4-a716-446655440001";

const snapshot: DocumentSnapshot = {
  pickupContactName: "Nguyễn Văn An",
  pickupPhone: "0912345678",
  pickupAddress: "Cầu Giấy, Hà Nội",

  recipientName: "Trần Thị Bình",
  recipientPhone: "0987654321",
  deliveryAddress: "Đống Đa, Hà Nội",

  weightGram: 1500,
  note: "Giao hàng cẩn thận",

  orderId:
    "550e8400-e29b-41d4-a716-446655440000",

  trackingCode: "abcdefghijklmnopqrstuv",
  feeVnd: 25000,
  createdAt: "2026-11-25T10:00:00Z",

  trackingUrl:
    `${publicAppUrl}/track/abcdefghijklmnopqrstuv`
};

function makeBody(
  data: DocumentSnapshot = snapshot
) {
  return {
    jobId,
    snapshot: data,
    payloadHash: computePayloadHash(data)
  };
}

describe("Document HTTP API", () => {
  let directory: string;
  let storage: LocalDocumentStorage;
  let app: Express;

  beforeEach(async () => {
    directory = await mkdtemp(
      join(tmpdir(), "quickship-http-")
    );

    storage =
      new LocalDocumentStorage(directory);

    app = createDocumentApp({
      serviceToken: token,
      checkStorageReady: async () => true,
      documentService: new DocumentService(
        storage,
        publicAppUrl
      )
    });
  });

  afterEach(async () => {
    await rm(directory, {
      recursive: true,
      force: true
    });
  });

  it("only signs an authenticated request for the stored order and job", async () => {
    const signedKeys: string[] = [];
    const signer = Object.assign(storage, {
      async signPdfDownload(key: string, ttl: number) {
        expect(ttl).toBe(300);
        signedKeys.push(key);
        return "https://storage.example.test/test.pdf";
      }
    });
    const testApp = createDocumentApp({
      serviceToken: token, documentService: new DocumentService(signer, publicAppUrl)
    });
    const ids = { jobId, orderId: snapshot.orderId };
    await request(testApp).get(endpoint).query(ids).expect(401);
    await request(testApp).get(endpoint).set("Authorization", `Bearer ${token}`).query(ids).expect(404);
    await request(testApp).post(endpoint).set("Authorization", `Bearer ${token}`).send(makeBody()).expect(200);
    await request(testApp).get(endpoint).set("Authorization", `Bearer ${token}`)
      .query({ jobId, orderId: jobId }).expect(404);
    expect(signedKeys).toEqual([]);
    const res = await request(testApp).get(endpoint).set("Authorization", `Bearer ${token}`).query(ids).expect(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(Date.parse(res.body.data.expiresAt)).toBeGreaterThan(Date.now());
    expect(signedKeys).toEqual([`documents/${ids.orderId}/${jobId}.pdf`]);
  });

  it("renders and stores a PDF through HTTP", async () => {
    const res = await request(app)
      .post(endpoint)
      .set("Authorization", `Bearer ${token}`)
      .send(makeBody());

    expect(res.status).toBe(200);

    expect(res.body.data.jobId).toBe(jobId);

    expect(res.body.data.objectKey).toBe(
      `documents/${snapshot.orderId}/${jobId}.pdf`
    );

    const pdf = await storage.readPdf(
      res.body.data.objectKey
    );

    expect(pdf).not.toBeNull();

    expect(
      pdf!.subarray(0, 5).toString()
    ).toBe("%PDF-");

    expect(res.body.data.sha256).toBe(
      sha256Hex(pdf!)
    );

    expect(
      res.headers["x-request-id"]
    ).toBeTruthy();
  });

  it("rejects a missing service token", async () => {
    const res = await request(app)
      .post(endpoint)
      .send(makeBody());

    expect(res.status).toBe(401);

    expect(res.body.error.code).toBe(
      "UNAUTHENTICATED"
    );
  });

  it("rejects an incorrect service token", async () => {
    const res = await request(app)
      .post(endpoint)
      .set("Authorization", "Bearer wrong-token")
      .send(makeBody());

    expect(res.status).toBe(401);

    expect(res.body.error.code).toBe(
      "UNAUTHENTICATED"
    );
  });

  it("rejects an invalid document request", async () => {
    const res = await request(app)
      .post(endpoint)
      .set("Authorization", `Bearer ${token}`)
      .send({
        jobId: "invalid-id"
      });

    expect(res.status).toBe(400);

    expect(res.body.error.code).toBe(
      "VALIDATION_ERROR"
    );
  });

  it("rejects unknown snapshot properties", async () => {
    const res = await request(app)
      .post(endpoint)
      .set("Authorization", `Bearer ${token}`)
      .send({
        ...makeBody(),
        snapshot: {
          ...snapshot,
          extra: "not-allowed"
        }
      });

    expect(res.status).toBe(400);

    expect(res.body.error.code).toBe(
      "VALIDATION_ERROR"
    );
  });

  it("rejects a mismatched payload hash", async () => {
    const res = await request(app)
      .post(endpoint)
      .set("Authorization", `Bearer ${token}`)
      .send({
        ...makeBody(),
        payloadHash: "0".repeat(64)
      });

    expect(res.status).toBe(400);

    expect(res.body.error.code).toBe(
      "VALIDATION_ERROR"
    );
  });

  it("replays the same job successfully", async () => {
    const first = await request(app)
      .post(endpoint)
      .set("Authorization", `Bearer ${token}`)
      .send(makeBody());

    const second = await request(app)
      .post(endpoint)
      .set("Authorization", `Bearer ${token}`)
      .send(makeBody());

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);

    expect(second.body).toEqual(first.body);
  });

  it("rejects a job with a different payload", async () => {
    const first = await request(app)
      .post(endpoint)
      .set("Authorization", `Bearer ${token}`)
      .send(makeBody());

    expect(first.status).toBe(200);

    const second = await request(app)
      .post(endpoint)
      .set("Authorization", `Bearer ${token}`)
      .send(
        makeBody({
          ...snapshot,
          note: "Modified payload"
        })
      );

    expect(second.status).toBe(409);

    expect(second.body.error.code).toBe(
      "IDEMPOTENCY_CONFLICT"
    );
  });

  it("preserves the incoming request ID", async () => {
    const res = await request(app)
      .post(endpoint)
      .set("X-Request-Id", "quickship-test-001")
      .set("Authorization", "Bearer wrong-token")
      .send(makeBody());

    expect(res.status).toBe(401);

    expect(
      res.headers["x-request-id"]
    ).toBe("quickship-test-001");

    expect(res.body.error.requestId).toBe(
      "quickship-test-001"
    );
  });

  it("returns a structured error for malformed JSON", async () => {
    const res = await request(app)
      .post(endpoint)
      .set("Authorization", `Bearer ${token}`)
      .set("Content-Type", "application/json")
      .send('{"jobId":');

    expect(res.status).toBe(400);

    expect(res.body.error.code).toBe(
      "VALIDATION_ERROR"
    );

    expect(res.body.error.requestId).toBe(
      res.headers["x-request-id"]
    );
  });

  it("returns 503 when storage is unavailable", async () => {
    const brokenStorage =
      new LocalDocumentStorage(directory);

    await rm(directory, {
      recursive: true,
      force: true
    });

    const { writeFile } =
      await import("node:fs/promises");

    await writeFile(directory, "not-a-directory");

    const brokenApp = createDocumentApp({
      serviceToken: token,
      documentService: new DocumentService(
        brokenStorage,
        publicAppUrl
      )
    });

    const res = await request(brokenApp)
      .post(endpoint)
      .set("Authorization", `Bearer ${token}`)
      .send(makeBody());

    expect(res.status).toBe(503);

    expect(res.body.error.code).toBe(
      "DEPENDENCY_UNAVAILABLE"
    );
  });
});
