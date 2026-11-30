import { describe, expect, it } from "vitest";

import {
  buildLeaveRoutingCategoryPreview,
  formatLeaveRoutingActor,
} from "@/src/modules/hr/lib/leave-routing-preview";

describe("formatLeaveRoutingActor", () => {
  it("formats HR capability pool", () => {
    expect(
      formatLeaveRoutingActor({
        assigneeKind: "CAPABILITY",
        capabilityCode: "leave.manage",
        isCapabilityPool: true,
      }),
    ).toBe("HR (leave.manage)");
  });

  it("formats person with seat", () => {
    expect(
      formatLeaveRoutingActor({
        assigneeKind: "IMMEDIATE_SUPERVISOR",
        employeeName: "Ada Manager",
        positionTitle: "Manager FA",
      }),
    ).toBe("Ada Manager · Manager FA");
  });
});

describe("buildLeaveRoutingCategoryPreview", () => {
  it("joins actors into a readable line", () => {
    const preview = buildLeaveRoutingCategoryPreview({
      category: "VACATION",
      pipeline: {
        kind: "APPROVE",
        steps: [
          { assigneeKind: "IMMEDIATE_SUPERVISOR" },
          {
            assigneeKind: "CAPABILITY",
            capabilityCode: "leave.manage",
          },
        ],
      },
      steps: [
        {
          sequenceNumber: 1,
          assigneeKind: "IMMEDIATE_SUPERVISOR",
          label: "Supervisor",
          actor: "Ada · Manager",
          ok: true,
        },
        {
          sequenceNumber: 2,
          assigneeKind: "CAPABILITY",
          label: "HR",
          actor: "HR (leave.manage)",
          ok: true,
        },
      ],
    });

    expect(preview.line).toBe(
      "Vacation → Ada · Manager → HR (leave.manage)",
    );
    expect(preview.ok).toBe(true);
  });
});
