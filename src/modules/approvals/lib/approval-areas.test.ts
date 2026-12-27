import { describe, expect, it } from "vitest";

import { approvalAreas } from "@/src/modules/approvals/lib/approval-areas";

describe("approvals explained", () => {
  it("lists every approvals page, by the name it has in Settings", () => {
    expect(approvalAreas(() => true).map((area) => area.label)).toEqual([
      "Approval routes",
      "Workflow Studio",
      "Who approves for whom",
      "Signing authority",
      "Approval policy",
      "Leave approval options",
    ]);
  });

  it("leaves out pages the viewer can't open", () => {
    expect(approvalAreas((...codes) => codes.includes("people.manage")).map((area) => area.href)).toEqual(["/settings/approvals"]);
  });
});
