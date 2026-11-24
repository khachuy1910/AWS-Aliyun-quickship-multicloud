import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tempDir = mkdtempSync(join(tmpdir(), "quickship-contracts-"));
const tempOut = join(tempDir, "openapi.generated.ts");

try {
  execFileSync("npx", ["openapi-typescript", "contracts/openapi.json", "-o", tempOut], {
    stdio: "inherit",
    shell: process.platform === "win32"
  });
  const generated = readFileSync(tempOut, "utf8");
  const committed = readFileSync("packages/contracts/src/openapi.generated.ts", "utf8");
  if (generated !== committed) {
    console.error("ERROR: packages/contracts/src/openapi.generated.ts lệch với contracts/openapi.json. Hãy chạy: npm run contracts:generate");
    process.exit(1);
  }
  console.log("OK: contracts types khớp với contracts/openapi.json");
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}