
import { describe, it, expect } from "vitest";

import {
  canonicalJson,
  sha256Hex,
  computePayloadHash,
  verifyPayloadHash
} from "./payload-hash.js";

describe("Canonical JSON", () => {
  it("sorts object keys", () => {
    expect(
      canonicalJson({ b: 2, a: 1 })
    ).toBe('{"a":1,"b":2}');
  });

  it("sorts nested object keys recursively", () => {
    const value = {
      z: 1,
      a: {
        d: 4,
        c: 3
      }
    };

    expect(
      canonicalJson(value)
    ).toBe('{"a":{"c":3,"d":4},"z":1}');
  });

  it("preserves array order", () => {
    expect(
      canonicalJson([3, 1, 2])
    ).toBe("[3,1,2]");
  });

  it("preserves Vietnamese strings", () => {
    expect(
      canonicalJson({ name: "Nguyễn Văn An" })
    ).toBe('{"name":"Nguyễn Văn An"}');
  });

  it("rejects undefined values", () => {
    expect(() =>
      canonicalJson({ a: undefined })
    ).toThrow();
  });

  it("rejects NaN values", () => {
    expect(() =>
      canonicalJson({ a: NaN })
    ).toThrow();
  });

  it("rejects Infinity values", () => {
    expect(() =>
      canonicalJson({ a: Infinity })
    ).toThrow();
  });

  it("handles null and boolean values", () => {
    expect(
      canonicalJson({
        active: true,
        value: null
      })
    ).toBe('{"active":true,"value":null}');
  });
});

describe("SHA-256 Payload Hash", () => {
  it("matches a known SHA-256 fixture", () => {
    expect(
      computePayloadHash({ b: 2, a: 1 })
    ).toBe(
      "43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777"
    );
  });

  it("produces the same hash regardless of key order", () => {
    expect(
      computePayloadHash({ b: 2, a: 1 })
    ).toBe(
      computePayloadHash({ a: 1, b: 2 })
    );
  });

  it("produces a different hash for different payloads", () => {
    expect(
      computePayloadHash({ weightGram: 1000 })
    ).not.toBe(
      computePayloadHash({ weightGram: 2000 })
    );
  });

  it("produces a lowercase 64-character hash", () => {
    expect(
      computePayloadHash({ name: "Nguyễn Văn An" })
    ).toMatch(/^[a-f0-9]{64}$/);
  });

  it("accepts a matching payload hash", () => {
    const snapshot = { weightGram: 1500 };
    const hash = computePayloadHash(snapshot);

    expect(
      verifyPayloadHash(snapshot, hash)
    ).toBe(true);
  });

  it("rejects a mismatched payload hash", () => {
    const original = { weightGram: 1500 };
    const modified = { weightGram: 2000 };

    expect(
      verifyPayloadHash(
        modified,
        computePayloadHash(original)
      )
    ).toBe(false);
  });

  it("supports hashing binary file content", () => {
    expect(
      sha256Hex(Buffer.from("abc", "utf8"))
    ).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
  });
});
