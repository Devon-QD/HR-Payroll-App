import { describe, expect, it, vi } from "vitest";

vi.mock("@/src/core/dashboard/get-operational-home", () => ({}));

import type { OperationalHomeDashboard } from "@/src/core/dashboard/get-operational-home";
import { getNeedsYouActions } from "@/src/core/dashboard/get-needs-you-actions";

function dashboard(overrides: Partial<OperationalHomeDashboard>): OperationalHomeDashboard {
  return {
    pendingLeaveForMe: [],
    contractsExpiring: [],
    probationsEnding: [],
    canViewAssets: false,
    assetAttention: { warrantyWithin90Count: 0, inRepairCount: 0, overdueLoanCount: 0, availableCount: 0, assignedCount: 0 },
    vacationForfeitureWarning: null,
    canApproveLeave: false,
    pendingLeaveCount: 0,
    canViewContracts: false,
    contractsExpiringCount: 0,
    probationsEndingSoonCount: 0,
    changeRequestsWaiting: { personal: 0, bank: 0 },
    accessReviewDue: false,
    draftsWaiting: { employee: 0, asset: 0 },
    myLifecycleTasks: [],
    unassignedLifecycleTaskCount: 0,
    ...overrides,
  } as unknown as OperationalHomeDashboard;
}

describe("Needs you: hire / exit tasks", () => {
  it("lists my tasks, overdue ones as urgent, and counts them", async () => {
    const result = await getNeedsYouActions(
      dashboard({
        myLifecycleTasks: [
          { id: "t1", kind: "onboarding", label: "Issue laptop", employeeId: "e1", employeeName: "Ana R", dueAt: "2020-01-02T00:00:00.000Z" },
          { id: "t2", kind: "offboarding", label: "Collect badge", employeeId: "e2", employeeName: "Ben S", dueAt: null },
        ],
      }),
    );
    const tasks = result.actions.filter((action) => action.category === "lifecycle");
    expect(tasks.map((task) => task.title)).toEqual(["Issue laptop · Ana R", "Collect badge · Ben S"]);
    expect(tasks[0]).toMatchObject({ urgency: "high", href: "/people/employees/e1/lifecycle" });
    expect(tasks[0]!.reason).toMatch(/Onboarding task · overdue since/);
    expect(tasks[1]).toMatchObject({ urgency: "medium", reason: "Offboarding task" });
    expect(result.categories.find((category) => category.id === "lifecycle")?.count).toBe(2);
  });

  it("tells HR about tasks nobody owns", async () => {
    const result = await getNeedsYouActions(dashboard({ unassignedLifecycleTaskCount: 3 }));
    expect(result.actions.find((action) => action.id === "lifecycle-unassigned")?.reason).toBe("3 open tasks need an owner");
  });
});
