import { describe, expect, it } from "vitest";

import { diskProblem, downtimeProblem, gapMinutes, healthChanges } from "@/src/modules/admin/lib/system-health";

const GiB = 1024 ** 3;

describe("system health rules", () => {
  it("flags low disk by fraction or absolute space", () => {
    expect(diskProblem(50 * GiB, 100 * GiB)).toBeNull();
    expect(diskProblem(4 * GiB, 1000 * GiB)?.code).toBe("DISK_LOW");
    expect(diskProblem(8 * GiB, 100 * GiB)?.message).toMatch(/8\.0 GB \(8%\) free/);
  });

  it("reports a gap in checks as downtime", () => {
    const previous = new Date("2026-12-03T10:00:00Z");
    expect(gapMinutes(previous, new Date("2026-12-03T10:15:00Z"))).toBe(15);
    expect(downtimeProblem(15, previous)).toBeNull();
    expect(downtimeProblem(95, previous)?.message).toMatch(/about 95 minutes \(since 2026-12-03 10:00 UTC\)/);
    expect(downtimeProblem(180, previous)?.message).toMatch(/about 3\.0 hours/);
    expect(downtimeProblem(null, null)).toBeNull();
  });

  it("notifies only about new and cleared problems", () => {
    const scanner = { code: "SCANNER_DOWN", message: "x" };
    const disk = { code: "DISK_LOW", message: "y" };
    expect(healthChanges([], [scanner])).toEqual({ appeared: [scanner], cleared: [] });
    expect(healthChanges([scanner], [scanner])).toEqual({ appeared: [], cleared: [] });
    expect(healthChanges([scanner, disk], [disk])).toEqual({ appeared: [], cleared: [scanner] });
    const down = { code: "DOWNTIME", message: "z" };
    expect(healthChanges([down], [])).toEqual({ appeared: [], cleared: [] });
  });
});
