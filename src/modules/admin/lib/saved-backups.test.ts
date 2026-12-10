import { describe, expect, it } from "vitest";

import type { BackupRunRow } from "@/src/modules/admin/data/backup-settings";
import { savedRestoreName } from "./backup-restore";
import { mergeSavedBackups } from "./saved-backups";

const run = (over: Partial<BackupRunRow>): BackupRunRow => ({
  id: "x", kind: "BACKUP", trigger: "SCHEDULED", status: "OK", requestedAt: "2026-12-10T06:00:00.000Z", finishedAt: null,
  bytes: 10, fileName: null, usbState: "ok", networkState: "off", detail: null, requestedBy: null, ...over,
});
const file = (name: string) => ({ name, takenAt: "2026-12-10T06:00:00.000Z", bytes: 10, tiers: ["daily" as const] });

describe("mergeSavedBackups", () => {
  it("lists each saved backup once, with the run that made it", () => {
    const runs = [
      run({ id: "bk_20261210T060001Z", status: "PARTIAL", usbState: "missing" }),
      run({ id: "cmx1", trigger: "REQUESTED", fileName: "hr-payroll-20261209T101010Z.tar.gpg", requestedBy: "Ann" }),
      run({ id: "t1", kind: "TEST" }),
      run({ id: "r1", kind: "RESTORE" }),
      run({ id: "bk_20261101T060001Z" }), // pruned: no file any more
    ];
    const { saved, activity } = mergeSavedBackups(
      [file("hr-payroll-20261210T060001Z.tar.gpg"), file("hr-payroll-20261209T101010Z.tar.gpg"), file("hr-payroll-20261208T060001Z.tar.gpg")],
      runs,
    );
    expect(saved.map((s) => s.run?.id ?? null)).toEqual(["bk_20261210T060001Z", "cmx1", null]);
    expect(saved[0]!.run).toMatchObject({ status: "PARTIAL", usbState: "missing" });
    expect(saved[1]!.run).toMatchObject({ trigger: "REQUESTED", requestedBy: "Ann" });
    expect(activity.map((r) => r.id)).toEqual(["t1", "r1", "bk_20261101T060001Z"]);
  });
});

describe("savedRestoreName", () => {
  it("names a saved backup in the one shape the server helper accepts", () => {
    expect(savedRestoreName("weekly", "hr-payroll-20261210T060001Z.tar.gpg")).toBe("saved:weekly/hr-payroll-20261210T060001Z.tar.gpg");
    expect(() => savedRestoreName("daily", "../../etc/passwd")).toThrow();
    expect(() => savedRestoreName("daily", "hr-payroll-20261210T060001Z.tar.gpg/../x")).toThrow();
  });
});
