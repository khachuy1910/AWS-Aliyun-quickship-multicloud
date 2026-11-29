
import { describe, it, expect } from "vitest";

import {
  createOssDocumentStorage,
  OssDocumentStorage,
  type OssObjectClient
} from "./oss-storage.js";

import type {
  DocumentJobMetadata
} from "./storage.js";

const jobId =
  "550e8400-e29b-41d4-a716-446655440001";

const orderId =
  "550e8400-e29b-41d4-a716-446655440000";

const objectKey =
  `documents/${orderId}/${jobId}.pdf`;

const metadata: DocumentJobMetadata = {
  jobId,
  orderId,
  objectKey,
  payloadHash: "a".repeat(64)
};

function createFakeClient() {
  const objects = new Map<string, Buffer>();

  const uploadedHeaders: Record<
    string,
    string
  >[] = [];

  const client: OssObjectClient = {
    async get(key) {
      const content = objects.get(key);

      if (!content) {
        throw Object.assign(
          new Error("Object not found"),
          { code: "NoSuchKey" }
        );
      }

      return {
        content: Buffer.from(content)
      };
    },

    async put(key, content, options) {
      uploadedHeaders.push(
        options.headers
      );

      if (objects.has(key)) {
        throw Object.assign(
          new Error("Object already exists"),
          { code: "FileAlreadyExists" }
        );
      }

      objects.set(
        key,
        Buffer.from(content)
      );

      return {};
    }
  };

  return {
    client,
    objects,
    uploadedHeaders
  };
}

describe("OSS Document Storage - mocked SDK", () => {
  it("returns null for a missing job", async () => {
    const fake = createFakeClient();

    const storage =
      new OssDocumentStorage(fake.client);

    expect(
      await storage.getJob(jobId)
    ).toBeNull();
  });

  it("reserves and reads job metadata", async () => {
    const fake = createFakeClient();

    const storage =
      new OssDocumentStorage(fake.client);

    expect(
      await storage.reserveJob(metadata)
    ).toEqual(metadata);

    expect(
      await storage.getJob(jobId)
    ).toEqual(metadata);
  });

  it("does not overwrite existing metadata", async () => {
    const fake = createFakeClient();

    const storage =
      new OssDocumentStorage(fake.client);

    await storage.reserveJob(metadata);

    const replay =
      await storage.reserveJob({
        ...metadata,
        payloadHash: "b".repeat(64)
      });

    expect(replay).toEqual(metadata);
  });

  it("writes and reads PDF bytes", async () => {
    const fake = createFakeClient();

    const storage =
      new OssDocumentStorage(fake.client);

    const pdf = Buffer.from("%PDF-test");

    await storage.writePdfIfAbsent(
      objectKey,
      pdf
    );

    expect(
      await storage.readPdf(objectKey)
    ).toEqual(pdf);
  });

  it("does not overwrite an existing PDF", async () => {
    const fake = createFakeClient();

    const storage =
      new OssDocumentStorage(fake.client);

    const first = Buffer.from("%PDF-first");

    await storage.writePdfIfAbsent(
      objectKey,
      first
    );

    await storage.writePdfIfAbsent(
      objectKey,
      Buffer.from("%PDF-second")
    );

    expect(
      await storage.readPdf(objectKey)
    ).toEqual(first);
  });

  it("uses private ACL and forbid-overwrite headers", async () => {
    const fake = createFakeClient();

    const storage =
      new OssDocumentStorage(fake.client);

    await storage.writePdfIfAbsent(
      objectKey,
      Buffer.from("%PDF-test")
    );

    expect(
      fake.uploadedHeaders[0]
    ).toMatchObject({
      "x-oss-forbid-overwrite": "true",
      "x-oss-object-acl": "private",
      "Content-Type": "application/pdf"
    });
  });

  it("rejects invalid object keys", async () => {
    const fake = createFakeClient();

    const storage =
      new OssDocumentStorage(fake.client);

    await expect(
      storage.readPdf("../secret.txt")
    ).rejects.toThrow("Invalid object key");
  });

  it("does not expose SDK error details", async () => {
    const client: OssObjectClient = {
      async get() {
        throw new Error(
          "Sensitive SDK error details"
        );
      },

      async put() {
        throw new Error(
          "Sensitive SDK error details"
        );
      }
    };

    const storage =
      new OssDocumentStorage(client);

    await expect(
      storage.readPdf(objectKey)
    ).rejects.toThrow(
      "Unable to read OSS object"
    );

    await expect(
      storage.writePdfIfAbsent(
        objectKey,
        Buffer.from("%PDF-test")
      )
    ).rejects.toThrow(
      "Unable to write OSS object"
    );
  });
});

describe("OSS browser download links", () => {
  it.each([
    ["oss-ap-southeast-1-internal.aliyuncs.com", "oss-ap-southeast-1.aliyuncs.com"],
    ["oss-ap-southeast-1.aliyuncs.com", "oss-ap-southeast-1.aliyuncs.com"],
  ])("signs a browser-reachable URL for %s", async (origin, expected) => {
    const storage = createOssDocumentStorage({
      region: "oss-ap-southeast-1",
      endpoint: "https://" + origin,
      bucket: "quickship-test",
      accessKeyId: "test-id",
      accessKeySecret: "test-secret",
    });
    const link = new URL(await storage.signPdfDownload(objectKey, 300));
    expect(link.origin).toBe("https://quickship-test." + expected);
    expect(link.pathname).toBe("/" + objectKey);
    expect(link.searchParams.get("x-oss-expires")).toBe("300");
    expect(link.searchParams.get("x-oss-signature")).toBeTruthy();
  });
});
