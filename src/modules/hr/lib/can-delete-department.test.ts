import { describe, expect, it } from "vitest";

import {
  canDeleteDepartment,
  departmentDeletionBlockers,
  SWITCH_OFF_DEPARTMENT_HINT,
} from "@/src/modules/hr/lib/can-delete-department";
import { departmentDeleteConfirmMessage } from "@/src/modules/hr/lib/department-delete-copy";

describe("canDeleteDepartment", () => {
  it("allows delete when nothing uses the department", () => {
    expect(canDeleteDepartment({ name: "Stores" })).toEqual({ allowed: true });
    expect(
      canDeleteDepartment({
        name: "Stores",
        currentEmployeeCount: 0,
        assignmentCount: 0,
        positionBlockers: [],
      }),
    ).toEqual({ allowed: true });
  });

  it("refuses when anyone has ever worked there, so job history is kept", () => {
    const result = canDeleteDepartment({ name: "Finance", assignmentCount: 3 });
    expect(result.allowed).toBe(false);
    if (result.allowed) return;
    expect(result.blockers).toEqual([
      "It is named on 3 job history entries, and job history is kept.",
    ]);
    expect(result.reason).toContain("“Finance” cannot be deleted.");
    expect(result.reason).toContain(SWITCH_OFF_DEPARTMENT_HINT);
  });

  it("refuses when people are in the department now", () => {
    expect(departmentDeletionBlockers({ name: "X", currentEmployeeCount: 1 })).toEqual([
      "1 person is in this department now. Move them to another department first.",
    ]);
    expect(departmentDeletionBlockers({ name: "X", currentEmployeeCount: 4 })[0]).toBe(
      "4 people are in this department now. Move them to another department first.",
    );
  });

  it("names positions that fail the position delete check", () => {
    const blockers = departmentDeletionBlockers({
      name: "X",
      positionBlockers: [
        { title: "Clerk", reasons: ["1 employment contract reference this position"] },
        { title: "Head", reasons: ["2 leave acknowledgements reference this position"] },
      ],
    });
    expect(blockers).toHaveLength(1);
    expect(blockers[0]).toContain("This department still has 2 positions in use");
    expect(blockers[0]).toContain("“Clerk” (1 employment contract reference this position)");
    expect(blockers[0]).toContain("Move or remove them first.");
  });

  it("shortens a long list of positions", () => {
    const positionBlockers = Array.from({ length: 7 }, (_, i) => ({ title: `P${i}`, reasons: ["in use"] }));
    const [line] = departmentDeletionBlockers({ name: "X", positionBlockers });
    expect(line).toContain("and 2 more");
    expect(line).not.toContain("P6");
  });

  it("lists registry, stock, asset and other references with counts", () => {
    const blockers = departmentDeletionBlockers({
      name: "X",
      jobChangeCount: 1,
      employmentContractCount: 2,
      employmentRecordCount: 1,
      childDepartmentCount: 1,
      subDepartmentPositionCount: 2,
      registryRecordCount: 5,
      registryActionCount: 1,
      registryReferenceTypeCount: 1,
      stockIssueCount: 4,
      stockItemCount: 2,
      responsibleAssetCount: 3,
      assetRoleCount: 1,
      assetGrantCount: 2,
      policyCount: 1,
    });
    expect(blockers).toEqual([
      "It is named on 1 job change moving people in or out.",
      "It is named on 2 employment contracts.",
      "It is named on 1 employment record.",
      "It has 1 sub-department inside it. Move or delete those first.",
      "It is the sub-department of 2 positions in other departments.",
      "It is named on 5 registry records.",
      "It owns 1 registry follow-up.",
      "It is an issuing department on 1 registry reference type.",
      "Stock was issued to this department 4 times.",
      "It is the responsible department for 2 stock items.",
      "It is responsible for 3 assets.",
      "It has 1 asset custodian role.",
      "It is named on 2 asset access grants.",
      "It has 1 policy of its own.",
    ]);
  });
});

describe("departmentDeleteConfirmMessage", () => {
  it("lists what goes with the department", () => {
    const message = departmentDeleteConfirmMessage("Stores", ["2 unused positions in it"]);
    expect(message).toContain("Permanently delete department “Stores”?");
    expect(message).toContain("• 2 unused positions in it");
  });

  it("has no list when nothing else goes", () => {
    expect(departmentDeleteConfirmMessage("Stores", [])).not.toContain("This also removes");
  });
});
