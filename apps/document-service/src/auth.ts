
import { createHash, timingSafeEqual } from "node:crypto";

export function isValidServiceToken(
  authorization: string | undefined,
  expectedToken: string | undefined
): boolean {
  if (!authorization || !expectedToken) {
    return false;
  }

  const match = /^Bearer ([^\s]+)$/i.exec(authorization);

  if (!match) {
    return false;
  }

  const suppliedHash = createHash("sha256")
    .update(match[1]!)
    .digest();

  const expectedHash = createHash("sha256")
    .update(expectedToken)
    .digest();

  return timingSafeEqual(suppliedHash, expectedHash);
}
