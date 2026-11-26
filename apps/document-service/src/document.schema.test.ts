
import { describe, it, expect } from "vitest";
import { renderDocumentRequestSchema } from "./document.schema.js";

const validSnapshot = {
  pickupContactName: "Nguyễn Văn An",
  pickupPhone: "0912345678",
  pickupAddress: "Cầu Giấy, Hà Nội",

  recipientName: "Trần Thị Bình",
  recipientPhone: "0987654321",
  deliveryAddress: "Đống Đa, Hà Nội",

  weightGram: 1500,
  note: "Giao hàng cẩn thận",

  orderId: "550e8400-e29b-41d4-a716-446655440000",
  trackingCode: "abcdefghijklmnopqrstuv",
  feeVnd: 25000,
  createdAt: "2026-11-25T10:00:00Z",
  trackingUrl:
    "https://example.com/track/abcdefghijklmnopqrstuv"
};

const validRequest = {
  jobId: "550e8400-e29b-41d4-a716-446655440001",
  payloadHash: "a".repeat(64),
  snapshot: validSnapshot
};

describe("Document Request Validation", () => {
  it("accepts a valid request with Vietnamese text", () => {
    expect(
      renderDocumentRequestSchema.safeParse(validRequest).success
    ).toBe(true);
  });

  it("rejects an invalid job ID", () => {
    const result = renderDocumentRequestSchema.safeParse({
      ...validRequest,
      jobId: "invalid-id"
    });

    expect(result.success).toBe(false);
  });

  it("rejects an invalid payload hash", () => {
    const result = renderDocumentRequestSchema.safeParse({
      ...validRequest,
      payloadHash: "invalid-hash"
    });

    expect(result.success).toBe(false);
  });

  it("rejects unknown request fields", () => {
    const result = renderDocumentRequestSchema.safeParse({
      ...validRequest,
      extraField: "not-allowed"
    });

    expect(result.success).toBe(false);
  });

  it("rejects unknown snapshot fields", () => {
    const result = renderDocumentRequestSchema.safeParse({
      ...validRequest,
      snapshot: {
        ...validSnapshot,
        extraField: "not-allowed"
      }
    });

    expect(result.success).toBe(false);
  });

  it("rejects invalid phone numbers", () => {
    const result = renderDocumentRequestSchema.safeParse({
      ...validRequest,
      snapshot: {
        ...validSnapshot,
        pickupPhone: "abc"
      }
    });

    expect(result.success).toBe(false);
  });

  it("rejects weight above 30000 grams", () => {
    const result = renderDocumentRequestSchema.safeParse({
      ...validRequest,
      snapshot: {
        ...validSnapshot,
        weightGram: 30001
      }
    });

    expect(result.success).toBe(false);
  });

  it("rejects a negative fee", () => {
    const result = renderDocumentRequestSchema.safeParse({
      ...validRequest,
      snapshot: {
        ...validSnapshot,
        feeVnd: -1000
      }
    });

    expect(result.success).toBe(false);
  });

  it("rejects an invalid tracking code", () => {
    const result = renderDocumentRequestSchema.safeParse({
      ...validRequest,
      snapshot: {
        ...validSnapshot,
        trackingCode: "123"
      }
    });

    expect(result.success).toBe(false);
  });

  it("rejects an invalid timestamp", () => {
    const result = renderDocumentRequestSchema.safeParse({
      ...validRequest,
      snapshot: {
        ...validSnapshot,
        createdAt: "invalid-date"
      }
    });

    expect(result.success).toBe(false);
  });

  it("rejects an invalid tracking URL", () => {
    const result = renderDocumentRequestSchema.safeParse({
      ...validRequest,
      snapshot: {
        ...validSnapshot,
        trackingUrl: "invalid-url"
      }
    });

    expect(result.success).toBe(false);
  });

  it("accepts a snapshot without an optional note", () => {
    const { note: _note, ...snapshotWithoutNote } =
      validSnapshot;

    const result = renderDocumentRequestSchema.safeParse({
      ...validRequest,
      snapshot: snapshotWithoutNote
    });

    expect(result.success).toBe(true);
  });
});
