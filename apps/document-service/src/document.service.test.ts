
import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi
} from "vitest";

import {
  mkdtemp,
  rm
} from "node:fs/promises";

import { tmpdir } from "node:os";
import { join } from "node:path";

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
  DocumentSnapshot,
  RenderDocumentRequest
} from "./document.schema.js";

const publicAppUrl = "https://example.com";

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

function makeRequest(
  data: DocumentSnapshot = snapshot
): RenderDocumentRequest {
  return {
    jobId,
    snapshot: data,
    payloadHash: computePayloadHash(data)
  };
}

describe("Document Service Local Integration", () => {
  let directory: string;
  let storage: LocalDocumentStorage;
  let service: DocumentService;

  beforeEach(async () => {
    directory = await mkdtemp(
      join(tmpdir(), "quickship-doc-")
    );

    storage = new LocalDocumentStorage(directory);

    service = new DocumentService(
      storage,
      publicAppUrl
    );
  });

  afterEach(async () => {
    await rm(directory, {
      recursive: true,
      force: true
    });
  });

  it("renders and stores a real PDF", async () => {
    const result = await service.render(
      makeRequest()
    );

    expect(result.jobId).toBe(jobId);

    expect(result.objectKey).toBe(
      `documents/${snapshot.orderId}/${jobId}.pdf`
    );

    const pdf = await storage.readPdf(
      result.objectKey
    );

    expect(pdf).not.toBeNull();

    expect(
      pdf!.subarray(0, 5).toString()
    ).toBe("%PDF-");

    expect(result.sha256).toBe(
      sha256Hex(pdf!)
    );
  });

  it("replays the same job without rendering again", async () => {
    const renderer = vi.fn(async () =>
      Buffer.from("%PDF-test-content")
    );

    const customService = new DocumentService(
      storage,
      publicAppUrl,
      renderer
    );

    const first = await customService.render(
      makeRequest()
    );

    const second = await customService.render(
      makeRequest()
    );

    expect(second).toEqual(first);
    expect(renderer).toHaveBeenCalledTimes(1);
  });

  it("replays successfully after service restart", async () => {
    const first = await service.render(
      makeRequest()
    );

    const restartedService = new DocumentService(
      new LocalDocumentStorage(directory),
      publicAppUrl
    );

    const second = await restartedService.render(
      makeRequest()
    );

    expect(second).toEqual(first);
  });

  it("rejects the same job ID with a different payload", async () => {
    await service.render(makeRequest());

    await expect(
      service.render(
        makeRequest({
          ...snapshot,
          note: "Changed payload"
        })
      )
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "IDEMPOTENCY_CONFLICT"
    });
  });

  it("rejects the same job ID with another order", async () => {
    await service.render(makeRequest());

    await expect(
      service.render(
        makeRequest({
          ...snapshot,
          orderId:
            "550e8400-e29b-41d4-a716-446655440009"
        })
      )
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "IDEMPOTENCY_CONFLICT"
    });
  });

  it("rejects a mismatched payload hash", async () => {
    await expect(
      service.render({
        ...makeRequest(),
        payloadHash: "0".repeat(64)
      })
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "VALIDATION_ERROR"
    });
  });

  it("rejects an unexpected tracking URL", async () => {
    await expect(
      service.render(
        makeRequest({
          ...snapshot,
          trackingUrl: "https://other.example.com"
        })
      )
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "VALIDATION_ERROR"
    });
  });

  it("recovers when metadata exists but PDF is missing", async () => {
    await storage.reserveJob({
      jobId,
      orderId: snapshot.orderId,
      payloadHash: computePayloadHash(snapshot),
      objectKey:
        `documents/${snapshot.orderId}/${jobId}.pdf`
    });

    const result = await service.render(
      makeRequest()
    );

    const pdf = await storage.readPdf(
      result.objectKey
    );

    expect(pdf).not.toBeNull();
  });

  it("returns the same stored PDF for concurrent retries", async () => {
    const results = await Promise.all([
      service.render(makeRequest()),
      service.render(makeRequest()),
      service.render(makeRequest())
    ]);

    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
  });

  it("rejects path traversal object keys", async () => {
    await expect(
      storage.readPdf("../secret.txt")
    ).rejects.toThrow("Invalid object key");
  });

  it("returns conflict for concurrent different payloads", async () => {
    const results = await Promise.allSettled([
      service.render(makeRequest()),
      service.render(
        makeRequest({
          ...snapshot,
          note: "Different payload"
        })
      )
    ]);

    const successful = results.filter(
      result => result.status === "fulfilled"
    );

    const failed = results.filter(
      result => result.status === "rejected"
    );

    expect(successful).toHaveLength(1);
    expect(failed).toHaveLength(1);

    expect(failed[0]).toMatchObject({
      status: "rejected",
      reason: {
        statusCode: 409,
        code: "IDEMPOTENCY_CONFLICT"
      }
    });
  });
});
