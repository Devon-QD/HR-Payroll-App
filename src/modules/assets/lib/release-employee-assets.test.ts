import { describe, expect, it } from "vitest";

import { releaseEmployeeAssets } from "@/src/modules/assets/lib/release-employee-assets";

function recordingClient() {
  const calls: Array<{ op: string; args: unknown }> = [];
  const client = {
    asset: {
      updateMany: async (args: unknown) => {
        calls.push({ op: "asset.updateMany", args });
        return { count: 2 };
      },
    },
    assetAssignment: {
      deleteMany: async (args: unknown) => {
        calls.push({ op: "assetAssignment.deleteMany", args });
        return { count: 3 };
      },
    },
  };
  return { calls, client };
}

describe("releaseEmployeeAssets", () => {
  it("is a no-op without employees", async () => {
    const { calls, client } = recordingClient();

    await expect(releaseEmployeeAssets(client as never, [])).resolves.toEqual({
      assetsReturned: 0,
      assignmentsDeleted: 0,
    });
    expect(calls).toEqual([]);
  });

  it("returns held assets before deleting the employees' assignments", async () => {
    const { calls, client } = recordingClient();
    const ids = ["e1", "e2"];

    await expect(releaseEmployeeAssets(client as never, ids)).resolves.toEqual({
      assetsReturned: 2,
      assignmentsDeleted: 3,
    });

    expect(calls).toEqual([
      {
        op: "asset.updateMany",
        args: {
          where: {
            status: "ASSIGNED",
            OR: [
              { assignedEmployeeId: { in: ids } },
              {
                assignments: {
                  some: { employeeId: { in: ids }, returnedAt: null },
                },
              },
            ],
          },
          data: { status: "AVAILABLE", assignedEmployeeId: null },
        },
      },
      {
        op: "asset.updateMany",
        args: {
          where: { assignedEmployeeId: { in: ids } },
          data: { assignedEmployeeId: null },
        },
      },
      {
        op: "assetAssignment.deleteMany",
        args: { where: { employeeId: { in: ids } } },
      },
    ]);
  });
});
