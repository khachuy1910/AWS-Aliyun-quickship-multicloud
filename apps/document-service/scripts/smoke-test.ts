
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

import {
  computePayloadHash,
  sha256Hex
} from "../src/payload-hash.js";

const baseUrl = "http://localhost:4000";

const token = "quickship-local-test-token";

const storageDir = join(
  tmpdir(),
  "quickship-p5-storage"
);

const trackingCode = "abcdefghijklmnopqrstuv";

const snapshot = {
  pickupContactName: "Nguyễn Văn An",
  pickupPhone: "0912345678",
  pickupAddress: "Cầu Giấy, Hà Nội",

  recipientName: "Trần Thị Bình",
  recipientPhone: "0987654321",
  deliveryAddress: "Đống Đa, Hà Nội",

  weightGram: 1500,
  note: "Giao hàng cẩn thận, tránh va đập.",

  orderId: randomUUID(),
  trackingCode,
  feeVnd: 25000,
  createdAt: new Date().toISOString(),

  trackingUrl:
    `https://example.com/track/${trackingCode}`
};

const jobId = randomUUID();

const body = {
  jobId,
  snapshot,
  payloadHash: computePayloadHash(snapshot)
};

async function sendRequest(
  payload: unknown,
  serviceToken = token
) {
  const response = await fetch(
    `${baseUrl}/internal/v1/documents`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${serviceToken}`,
        "X-Request-Id": randomUUID()
      },
      body: JSON.stringify(payload)
    }
  );

  const data = await response.json();

  return {
    status: response.status,
    data
  };
}

async function main(): Promise<void> {
  console.log("\n=== QUICKSHIP P5 SMOKE TEST ===\n");

  console.log("TEST 1: Render a real PDF");

  const first = await sendRequest(body);

  assert.equal(first.status, 200);

  console.log("PASS - HTTP 200");
  console.log(JSON.stringify(first.data, null, 2));

  const objectKey = first.data.data.objectKey;

  const pdfPath = join(storageDir, objectKey);

  const pdf = await readFile(pdfPath);

  assert.equal(
    pdf.subarray(0, 5).toString(),
    "%PDF-"
  );

  assert.equal(
    sha256Hex(pdf),
    first.data.data.sha256
  );

  console.log("PASS - PDF exists");
  console.log("PASS - PDF SHA-256 matches");

  console.log("\nTEST 2: Replay the same job");

  const replay = await sendRequest(body);

  assert.equal(replay.status, 200);
  assert.deepEqual(replay.data, first.data);

  console.log("PASS - Same objectKey and SHA-256");

  console.log("\nTEST 3: Same job, different payload");

  const modifiedSnapshot = {
    ...snapshot,
    note: "Changed payload"
  };

  const conflict = await sendRequest({
    jobId,
    snapshot: modifiedSnapshot,
    payloadHash:
      computePayloadHash(modifiedSnapshot)
  });

  assert.equal(conflict.status, 409);

  assert.equal(
    conflict.data.error.code,
    "IDEMPOTENCY_CONFLICT"
  );

  console.log("PASS - HTTP 409");
  console.log(JSON.stringify(conflict.data, null, 2));

  console.log("\nTEST 4: Invalid service token");

  const unauthorized = await sendRequest(
    body,
    "wrong-token"
  );

  assert.equal(unauthorized.status, 401);

  assert.equal(
    unauthorized.data.error.code,
    "UNAUTHENTICATED"
  );

  console.log("PASS - HTTP 401");

  console.log("\nTEST 5: Invalid payload hash");

  const invalidHash = await sendRequest({
    ...body,
    payloadHash: "0".repeat(64)
  });

  assert.equal(invalidHash.status, 400);

  assert.equal(
    invalidHash.data.error.code,
    "VALIDATION_ERROR"
  );

  console.log("PASS - HTTP 400");

  console.log("\n=== ALL SMOKE TESTS PASSED ===");

  console.log("\nPDF PATH:");
  console.log(pdfPath);

  console.log("\nEXPECTED QR URL:");
  console.log(snapshot.trackingUrl);

  console.log("\nPDF SIZE:", pdf.length, "bytes");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
