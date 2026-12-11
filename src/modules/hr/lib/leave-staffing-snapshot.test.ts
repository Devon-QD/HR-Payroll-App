import { describe, expect, it } from "vitest";

import {
  buildStaffingSnapshot,
  staffingChangeSentence,
} from "@/src/modules/hr/lib/leave-staffing-snapshot";

const capturedAt = "2026-12-11T12:00:00.000Z";

describe("staffingChangeSentence", () => {
  it("reports a newly approved overlap", () => {
    const previous = buildStaffingSnapshot({
      capturedAt,
      overlaps: [
        {
          employeeName: "A",
          status: "PENDING_APPROVAL",
          startDate: "2026-03-10",
          endDate: "2026-03-12",
        },
      ],
    });
    const current = buildStaffingSnapshot({
      capturedAt,
      overlaps: [
        {
          employeeName: "A",
          status: "APPROVED",
          startDate: "2026-03-10",
          endDate: "2026-03-12",
        },
      ],
    });

    expect(staffingChangeSentence(previous, current)).toContain(
      "one more approved absence",
    );
  });

  it("stays quiet when the overlap counts are unchanged", () => {
    const snapshot = buildStaffingSnapshot({
      capturedAt,
      overlaps: [],
    });
    expect(staffingChangeSentence(snapshot, snapshot)).toBeNull();
  });
});
