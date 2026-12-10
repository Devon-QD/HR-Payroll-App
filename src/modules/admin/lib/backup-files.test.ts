import { describe, expect, it } from "vitest";

import { backupStampDate, isBackupBundleName, mergeBackupEntries, parseSha256Line } from "./backup-files";

describe("isBackupBundleName", () => {
  it("accepts only the backup script's names", () => {
    expect(isBackupBundleName("hr-payroll-20261209T211001Z.tar.gpg")).toBe(true);
    for (const bad of [
      "../hr-payroll-20261209T211001Z.tar.gpg",
      "daily/hr-payroll-20261209T211001Z.tar.gpg",
      "hr-payroll-20261209T211001Z.tar.gpg.sha256",
      "hr-payroll-20261209T211001Z.tar",
      "hr-payroll-latest.tar.gpg",
      "backup.log",
      "",
    ]) {
      expect(isBackupBundleName(bad)).toBe(false);
    }
  });
});

describe("backupStampDate", () => {
  it("reads the UTC time from the name", () => {
    expect(backupStampDate("hr-payroll-20261209T211001Z.tar.gpg")?.toISOString()).toBe("2026-12-09T21:10:01.000Z");
  });
  it("rejects impossible dates", () => {
    expect(backupStampDate("hr-payroll-20261332T000000Z.tar.gpg")).toBeNull();
  });
});

describe("parseSha256Line", () => {
  it("takes the hash from sha256sum output", () => {
    const hash = "a".repeat(64);
    expect(parseSha256Line(`${hash}  hr-payroll-20261209T211001Z.tar.gpg\n`)).toBe(hash);
    expect(parseSha256Line("not a hash")).toBeNull();
  });
});

describe("mergeBackupEntries", () => {
  it("lists each backup once, newest first, with every folder that keeps it", () => {
    const rows = mergeBackupEntries([
      { name: "hr-payroll-20261201T060000Z.tar.gpg", tier: "monthly", bytes: 10 },
      { name: "hr-payroll-20261201T060000Z.tar.gpg", tier: "daily", bytes: 10 },
      { name: "hr-payroll-20261209T060000Z.tar.gpg", tier: "daily", bytes: 20 },
      { name: "junk.tar.gpg", tier: "daily", bytes: 1 },
    ]);
    expect(rows.map((r) => [r.name, r.tiers])).toEqual([
      ["hr-payroll-20261209T060000Z.tar.gpg", ["daily"]],
      ["hr-payroll-20261201T060000Z.tar.gpg", ["daily", "monthly"]],
    ]);
    expect(rows[0].takenAt).toBe("2026-12-09T06:00:00.000Z");
  });
});
