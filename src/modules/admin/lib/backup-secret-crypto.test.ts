import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { decryptBackupSecret, encryptBackupSecret } from "@/src/modules/admin/lib/backup-secret-crypto";

const SCRIPT = path.resolve(__dirname, "../../../../deploy/backup/decrypt-share-password.mjs");
const KEY = "test-auth-secret-at-least-16";

describe("backup share password encryption", () => {
  let previous: string | undefined;
  beforeEach(() => {
    previous = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = KEY;
    delete process.env.BACKUP_ENCRYPTION_KEY;
  });
  afterEach(() => {
    process.env.AUTH_SECRET = previous;
  });

  it("round-trips and never stores the plain password", () => {
    const stored = encryptBackupSecret("Nas pass: ü 123");
    expect(stored.startsWith("v1:")).toBe(true);
    expect(stored).not.toContain("Nas pass");
    expect(decryptBackupSecret(stored)).toBe("Nas pass: ü 123");
  });

  it("is read by the server script exactly as the app wrote it", () => {
    const stored = encryptBackupSecret("Share-Pa$$ word");
    const out = execFileSync(process.execPath, ["--input-type=module", "-"], {
      input: readFileSync(SCRIPT),
      env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", AUTH_SECRET: KEY, CIPHER: stored },
    });
    expect(out.toString("utf8")).toBe("Share-Pa$$ word");
  });

  it("refuses a password encrypted with another key", () => {
    const stored = encryptBackupSecret("x");
    process.env.AUTH_SECRET = "a-different-secret-value";
    expect(() => decryptBackupSecret(stored)).toThrow();
  });
});
