import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { RESTORE_STAGES, isBackupHelperReady, isRestoreRunId, stageStates, toRestoreProgress } from "./restore-progress";

const run = { status: "RUNNING", stage: "LOAD", progress: 40, detail: "Loading the records." };

describe("toRestoreProgress", () => {
  it("shows the stage and percentage while it runs, never 100", () => {
    expect(toRestoreProgress(run)).toEqual({ status: "RUNNING", stage: "LOAD", percent: 40, message: null });
    expect(toRestoreProgress({ ...run, progress: 100 }).percent).toBe(99);
  });
  it("copes with a helper that doesn't report stages", () => {
    expect(toRestoreProgress({ ...run, stage: null, progress: null })).toMatchObject({ stage: null, percent: 0 });
    expect(toRestoreProgress({ ...run, stage: "SOMETHING_NEW" }).stage).toBeNull();
  });
  it("gives the reason only when it failed: the finished text names people and files counts", () => {
    expect(toRestoreProgress({ ...run, status: "OK", detail: "Restored backup x (42 people)." })).toEqual({ status: "OK", stage: null, percent: 100, message: null });
    expect(toRestoreProgress({ ...run, status: "FAILED", detail: "Wrong passphrase." }).message).toBe("Wrong passphrase.");
  });
});

describe("stageStates", () => {
  it("ticks off what is finished", () => {
    expect(stageStates(toRestoreProgress(run))).toEqual(["done", "done", "current", "waiting", "waiting"]);
    expect(stageStates(toRestoreProgress({ ...run, status: "REQUESTED" })).every((s) => s === "waiting")).toBe(true);
    expect(stageStates(toRestoreProgress({ ...run, status: "OK" })).every((s) => s === "done")).toBe(true);
  });
});

describe("the restore script", () => {
  it("reports every stage the window lists, in order", () => {
    const script = readFileSync("deploy/backup/hr-restore.sh", "utf8");
    const reported = [...script.matchAll(/^progress ([A-Z_]+) (\d+) /gm)].map((m) => ({ code: m[1], percent: Number(m[2]) }));
    expect(reported.map((r) => r.code)).toEqual(RESTORE_STAGES.map((s) => s.code));
    expect(reported.map((r) => r.percent)).toEqual([...reported.map((r) => r.percent)].sort((a, b) => a - b));
  });
});

describe("isRestoreRunId", () => {
  it("accepts only the random ids restore requests get", () => {
    expect(isRestoreRunId("0123456789abcdef0123456789abcdef")).toBe(true);
    for (const bad of ["", "bk_20261210T060000Z", "backup_helper", "../x"]) expect(isRestoreRunId(bad)).toBe(false);
  });
});

describe("isBackupHelperReady", () => {
  const now = new Date("2026-12-13T12:00:00Z");
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
  it("is not ready on a new install with no helper", () => {
    expect(isBackupHelperReady({ marker: null, busy: false, lastNightly: null }, now)).toBe(false);
  });
  it("goes by the marker when there is one, even if a restored history has recent backups", () => {
    expect(isBackupHelperReady({ marker: ago(1), busy: false, lastNightly: null }, now)).toBe(true);
    expect(isBackupHelperReady({ marker: ago(60), busy: false, lastNightly: ago(60) }, now)).toBe(false);
  });
  it("accepts an older helper that still makes the nightly backup", () => {
    expect(isBackupHelperReady({ marker: null, busy: false, lastNightly: ago(10 * 60) }, now)).toBe(true);
    expect(isBackupHelperReady({ marker: null, busy: false, lastNightly: ago(48 * 60) }, now)).toBe(false);
  });
  it("is ready while it is busy with a long job", () => {
    expect(isBackupHelperReady({ marker: ago(60), busy: true, lastNightly: null }, now)).toBe(true);
  });
});
