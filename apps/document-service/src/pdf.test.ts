
import { describe, it, expect } from "vitest";

import {
  buildTrackingUrl,
  generateTrackingQr
} from "./qr.js";

import { renderDocumentPdf } from "./pdf.js";

import type {
  DocumentSnapshot
} from "./document.schema.js";

const trackingCode = "abcdefghijklmnopqrstuv";

const publicAppUrl = "https://example.com";

const snapshot: DocumentSnapshot = {
  pickupContactName: "Nguyễn Văn An",
  pickupPhone: "0912345678",
  pickupAddress: "Cầu Giấy, Hà Nội",

  recipientName: "Trần Thị Bình",
  recipientPhone: "0987654321",
  deliveryAddress: "Đống Đa, Hà Nội",

  weightGram: 1500,
  note: "Giao hàng cẩn thận",

  orderId: "550e8400-e29b-41d4-a716-446655440000",
  trackingCode,
  feeVnd: 25000,
  createdAt: "2026-11-25T10:00:00Z",
  trackingUrl:
    `${publicAppUrl}/track/${trackingCode}`
};

describe("Tracking QR", () => {
  it("builds a tracking URL from server config", () => {
    expect(
      buildTrackingUrl(publicAppUrl, trackingCode)
    ).toBe(
      `${publicAppUrl}/track/${trackingCode}`
    );
  });

  it("rejects an invalid tracking code", () => {
    expect(() =>
      buildTrackingUrl(publicAppUrl, "invalid")
    ).toThrow();
  });

  it("rejects an unsupported protocol", () => {
    expect(() =>
      buildTrackingUrl(
        "ftp://example.com",
        trackingCode
      )
    ).toThrow();
  });

  it("generates a PNG QR image", async () => {
    const result = await generateTrackingQr(
      snapshot.trackingUrl
    );

    expect(Buffer.isBuffer(result)).toBe(true);

    expect(
      result.subarray(0, 8).toString("hex")
    ).toBe("89504e470d0a1a0a");
  });
});

describe("Vietnamese Document PDF", () => {
  it("renders a PDF with Vietnamese data", async () => {
    const result = await renderDocumentPdf(
      snapshot,
      publicAppUrl
    );

    expect(Buffer.isBuffer(result)).toBe(true);

    expect(
      result.subarray(0, 5).toString()
    ).toBe("%PDF-");

    expect(result.length).toBeGreaterThan(1000);

    expect(
      result.subarray(-100).toString()
    ).toContain("%%EOF");
  });

  it("renders long addresses and notes", async () => {
    const result = await renderDocumentPdf(
      {
        ...snapshot,
        pickupAddress: "Đường Nguyễn Trãi, ".repeat(24),
        deliveryAddress: "Phường Thanh Xuân, ".repeat(24),
        note: "Giao hàng cẩn thận. ".repeat(45)
      },
      publicAppUrl
    );

    expect(
      result.subarray(0, 5).toString()
    ).toBe("%PDF-");

    expect(
      result.subarray(-100).toString()
    ).toContain("%%EOF");
  });
});
