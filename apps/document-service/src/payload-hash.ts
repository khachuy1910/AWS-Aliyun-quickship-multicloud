
import { createHash } from "node:crypto";

export function canonicalJson(value: unknown): string {
  if (value === null) {
    return "null";
  }

  if (typeof value === "string") {
    return JSON.stringify(value);
  }

  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("Non-finite numbers are not allowed");
    }

    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    const items: string[] = [];

    for (let index = 0; index < value.length; index++) {
      items.push(canonicalJson(value[index]));
    }

    return `[${items.join(",")}]`;
  }

  if (typeof value === "object") {
    const prototype = Object.getPrototypeOf(value);

    if (
      prototype !== Object.prototype &&
      prototype !== null
    ) {
      throw new TypeError("Only plain JSON objects are allowed");
    }

    const object = value as Record<string, unknown>;

    const entries = Object.keys(object)
      .sort()
      .map((key) => {
        const canonicalKey = JSON.stringify(key);
        const canonicalValue = canonicalJson(object[key]);

        return `${canonicalKey}:${canonicalValue}`;
      });

    return `{${entries.join(",")}}`;
  }

  throw new TypeError("Unsupported JSON value");
}

export function sha256Hex(value: string | Buffer): string {
  return createHash("sha256")
    .update(value)
    .digest("hex");
}

export function computePayloadHash(snapshot: unknown): string {
  return sha256Hex(canonicalJson(snapshot));
}

export function verifyPayloadHash(
  snapshot: unknown,
  expectedHash: string
): boolean {
  return computePayloadHash(snapshot) === expectedHash;
}
