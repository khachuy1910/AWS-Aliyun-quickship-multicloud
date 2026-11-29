import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tempDir = mkdtempSync(join(tmpdir(), "quickship-contracts-"));
const tempOut = join(tempDir, "openapi.generated.ts");

try {
  const require = createRequire(import.meta.url);
  const root = dirname(require.resolve("openapi-typescript/package.json"));
  execFileSync(process.execPath, [join(root, "bin/cli.js"), "contracts/openapi.json", "-o", tempOut], { stdio: "inherit" });
  const generated = readFileSync(tempOut, "utf8");
  const committed = readFileSync("packages/contracts/src/openapi.generated.ts", "utf8");
  if (generated.replace(/\r\n/g, "\n") !== committed.replace(/\r\n/g, "\n")) {
    console.error("ERROR: packages/contracts/src/openapi.generated.ts lệch với contracts/openapi.json. Hãy chạy: npm run contracts:generate");
    process.exit(1);
  }
  console.log("OK: contracts types khớp với contracts/openapi.json");
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}