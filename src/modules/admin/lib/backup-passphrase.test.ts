import { describe, expect, it } from "vitest";

import { cleanBackupPassphrase } from "@/src/modules/admin/lib/backup-passphrase";

describe("cleanBackupPassphrase", () => {
  it("keeps the passphrase exactly, without the trailing newline", () => {
    expect(cleanBackupPassphrase("abc+/DEF==")).toBe("abc+/DEF==");
    expect(cleanBackupPassphrase("abc+/DEF==\n")).toBe("abc+/DEF==");
    expect(cleanBackupPassphrase("abc\r\n")).toBe("abc");
  });

  it("does not trim spaces, which would change the passphrase", () => {
    expect(cleanBackupPassphrase(" a b ")).toBe(" a b ");
  });

  it("refuses anything that isn't a single-line passphrase", () => {
    expect(cleanBackupPassphrase(null)).toBeNull();
    expect(cleanBackupPassphrase("")).toBeNull();
    expect(cleanBackupPassphrase("\n")).toBeNull();
    expect(cleanBackupPassphrase("one\ntwo")).toBeNull();
    expect(cleanBackupPassphrase("x".repeat(1025))).toBeNull();
  });
});
