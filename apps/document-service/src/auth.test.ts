
import { describe, it, expect } from "vitest";
import { isValidServiceToken } from "./auth.js";

describe("Internal Service Authentication", () => {
  const token = "test-service-token";

  it("accepts a valid Bearer token", () => {
    expect(
      isValidServiceToken(`Bearer ${token}`, token)
    ).toBe(true);
  });

  it("rejects an incorrect token", () => {
    expect(
      isValidServiceToken("Bearer wrong-token", token)
    ).toBe(false);
  });

  it("rejects a missing authorization header", () => {
    expect(
      isValidServiceToken(undefined, token)
    ).toBe(false);
  });

  it("rejects an invalid authorization scheme", () => {
    expect(
      isValidServiceToken(`Basic ${token}`, token)
    ).toBe(false);
  });

  it("rejects an empty configured token", () => {
    expect(
      isValidServiceToken(`Bearer ${token}`, "")
    ).toBe(false);
  });

  it("rejects a missing configured token", () => {
    expect(
      isValidServiceToken(`Bearer ${token}`, undefined)
    ).toBe(false);
  });
});
