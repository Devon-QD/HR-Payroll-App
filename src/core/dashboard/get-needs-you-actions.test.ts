import { describe, expect, it, vi } from "vitest";

vi.mock("@/src/core/dashboard/get-operational-home", () => ({}));

import type { HomeSignals } from "@/src/core/dashboard/get-home-signals";
import type { OperationalHomeDashboard } from "@/src/core/dashboard/get-operational-home";
import { getNeedsYouActions, listFields } from "@/src/core/dashboard/get-needs-you-actions";

function dashboard(overrides: Partial<OperationalHomeDashboard & HomeSignals>): OperationalHomeDashboard {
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
    probationWarningDays: 30,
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
          { id: "t1", kind: "onboarding", label: "Issue laptop", employeeId: "e1", employeeName: "Ana R", dueAt: "2020-01-02T00:00:00.000Z", href: "/notifications?item=t1" },
          { id: "t2", kind: "offboarding", label: "Collect badge", employeeId: "e2", employeeName: "Ben S", dueAt: null, href: "/notifications?item=t2" },
        ],
      }),
    );
    const tasks = result.actions.filter((action) => action.category === "lifecycle");
    expect(tasks.map((task) => task.title)).toEqual(["Issue laptop · Ana R", "Collect badge · Ben S"]);
    expect(tasks[0]).toMatchObject({ urgency: "high", href: "/notifications?item=t1" });
    expect(tasks[0]!.reason).toMatch(/Onboarding task · overdue since/);
    expect(tasks[1]).toMatchObject({ urgency: "medium", reason: "Offboarding task" });
    expect(result.categories.find((category) => category.id === "lifecycle")?.count).toBe(2);
  });

  it("counts every row, including the access review", async () => {
    const result = await getNeedsYouActions(
      dashboard({
        canViewContracts: true,
        probationsEndingSoonCount: 1,
        probationsEnding: [
          {
            id: "p1",
            employeeId: "e1",
            employeeName: "Ana R",
            positionTitle: "Officer",
            probationEndDate: "2026-12-20",
            daysUntilEnd: 8,
          },
        ],
        accessReviewDue: true,
      }),
    );
    expect(result.actions.map((action) => action.id)).toEqual(["probation-p1", "access-review-due"]);
    expect(result.attentionTotal).toBe(2);
    expect(result.categories.find((category) => category.id === "probation")?.count).toBe(1);
  });

  it("lists probations only inside the organisation's warning window", async () => {
    const row = { employeeId: "e1", employeeName: "Ana R", positionTitle: "Officer", probationEndDate: "2027-01-20" };
    const probationsEnding = [
      { ...row, id: "p-near", daysUntilEnd: 10 },
      { ...row, id: "p-far", daysUntilEnd: 40 },
    ];
    const standard = await getNeedsYouActions(dashboard({ canViewContracts: true, probationsEnding }));
    expect(standard.actions.map((action) => action.id)).toEqual(["probation-p-near"]);
    const wider = await getNeedsYouActions(dashboard({ canViewContracts: true, probationsEnding, probationWarningDays: 45 }));
    expect(wider.actions.map((action) => action.id)).toEqual(["probation-p-near", "probation-p-far"]);
    const narrower = await getNeedsYouActions(dashboard({ canViewContracts: true, probationsEnding, probationWarningDays: 7 }));
    expect(narrower.actions.map((action) => action.id)).toEqual([]);
  });

  it("opens the decision, keeps overdue probations, and follows leavers to the exit", async () => {
    const probation = { employeeId: "e1", employeeName: "Ana R", positionTitle: "Officer", probationEndDate: "2026-12-01" };
    const result = await getNeedsYouActions(
      dashboard({
        canViewContracts: true,
        canDecideProbation: true,
        probationsEndingSoonCount: 1,
        probationsEnding: [{ ...probation, id: "p1", daysUntilEnd: -11 }],
        probationLeavers: [
          { contractId: "c2", employeeId: "e2", employeeName: "Ben S", lastWorkingDay: "2026-12-20", daysUntilLast: 8, closed: false },
          { contractId: "c3", employeeId: "e3", employeeName: "Cy T", lastWorkingDay: "2026-12-01", daysUntilLast: -11, closed: true },
        ],
      }),
    );
    const byId = new Map(result.actions.map((action) => [action.id, action]));
    expect(byId.get("probation-p1")).toMatchObject({
      title: "Ana R's probation ended 11 days ago",
      href: "/people/employees/e1/contracts/p1/probation",
      urgency: "high",
    });
    expect(byId.get("probation-leaver-c2")).toMatchObject({ title: "Ben S's last day is in 8 days" });
    expect(byId.get("probation-leaver-c3")!.href).toBe("/people/employees/e3/lifecycle#offboarding");
    expect(result.categories.find((category) => category.id === "probation")?.count).toBe(3);
  });

  it("adds a follow-up only when there is something to do", async () => {
    const quiet = await getNeedsYouActions(dashboard({}));
    expect(quiet.actions.map((action) => action.id)).not.toContain("open-pay-run");

    const result = await getNeedsYouActions(
      dashboard({
        openPayRunCount: 1,
        openPayRunHref: "/payroll/runs/r1",
        openPayRunDetail: "PAY-000052",
        missingDocumentCount: 0,
      }),
    );
    expect(result.actions.find((action) => action.id === "open-pay-run")).toMatchObject({
      title: "A pay period is still open",
      reason: "PAY-000052",
      href: "/payroll/runs/r1",
    });
    expect(result.attentionTotal).toBe(1);
  });

  it("tells HR about tasks nobody owns", async () => {
    const result = await getNeedsYouActions(dashboard({ unassignedLifecycleTaskCount: 3 }));
    expect(result.actions.find((action) => action.id === "lifecycle-unassigned")?.reason).toBe("3 open tasks have nobody who can do them");
  });
});

describe("Needs you: personal details changes", () => {
  const change = (id: string, name: string, fields: string[]) => ({
    id, employeeId: `e-${id}`, employeeName: name, fields, createdAt: "2026-12-14T10:00:00.000Z",
  });

  it("lists each change on its own, and keeps the rest as one item", async () => {
    const result = await getNeedsYouActions(
      dashboard({
        changeRequestsWaiting: { personal: 3, bank: 0 },
        personalChangeRequests: [change("r1", "Ana R", ["Address"]), change("r2", "Ben S", ["Phone", "Address"])],
      }),
    );
    const changes = result.actions.filter((action) => action.category === "changes");
    expect(changes.map((action) => action.id)).toEqual(["change-r1", "change-r2", "change-requests-personal"]);
    expect(changes[0]).toMatchObject({ title: "Ana R asks to change their details", personName: "Ana R", employeeId: "e-r1" });
    expect(changes[1]!.reason).toMatch(/^Phone and Address · asked /);
    expect(changes[2]).toMatchObject({ title: "More personal details changes to review", reason: "1 more employee request waiting for HR" });
    expect(result.categories.find((category) => category.id === "changes")?.count).toBe(3);
  });

  it("keeps the single list item when none are listed one by one", async () => {
    const result = await getNeedsYouActions(dashboard({ changeRequestsWaiting: { personal: 2, bank: 0 } }));
    const item = result.actions.find((action) => action.id === "change-requests-personal");
    expect(item).toMatchObject({ title: "Personal details changes to review", reason: "2 employee requests waiting for HR" });
  });

  it("names the fields briefly", () => {
    expect(listFields([])).toBe("Details");
    expect(listFields(["Address"])).toBe("Address");
    expect(listFields(["Address", "Phone", "Email"])).toBe("Address, Phone and Email");
    expect(listFields(["A", "B", "C", "D", "E"])).toBe("A, B and 3 more");
  });
});

describe("Needs you: contracts ending", () => {
  const row = (id: string, settled: "leaving" | "renewing" | null) => ({
    id,
    employeeId: `e-${id}`,
    employeeName: `Person ${id}`,
    endDate: "2027-01-20",
    daysUntilExpiry: 20,
    positionTitle: "Officer",
    settled,
  });

  it("asks only about contracts whose end is not decided yet", async () => {
    const result = await getNeedsYouActions(
      dashboard({
        canViewContracts: true,
        contractsExpiringCount: 3,
        contractsExpiring: [row("k1", null), row("k2", "leaving"), row("k3", "renewing")],
      }),
    );
    const contracts = result.actions.filter((action) => action.category === "contracts");
    expect(contracts.map((action) => action.id)).toEqual(["contract-k1"]);
    expect(contracts[0]).toMatchObject({ urgency: "high", employeeId: "e-k1", href: "/people/employees/e-k1/contracts/k1" });
    expect(contracts[0]!.reason).toMatch(/ends \d/);
  });
});

describe("stock to reorder", () => {
  const alert = (n: number, level: "out" | "critical" | "reorder" = "reorder") => ({
    itemId: `item-${n}`,
    name: `Toner ${n}`,
    level,
    title: `Time to reorder: Toner ${n}`,
    message: "1 each available · reorder at 3.",
  });

  it("lists each item for people who see stock, opening Receive stock when they may receive", async () => {
    const result = await getNeedsYouActions(dashboard({ canViewStock: true, canReceiveStock: true, stockAlerts: [alert(1, "out"), alert(2)] }));
    const stock = result.actions.filter((a) => a.id.startsWith("stock-"));
    expect(stock.map((a) => [a.id, a.href, a.urgency, a.actionLabel])).toEqual([
      ["stock-item-1", "/assets/inventory/receive?item=item-1", "high", "Receive"],
      ["stock-item-2", "/assets/inventory/receive?item=item-2", "medium", "Receive"],
    ]);
    expect(result.categories.find((c) => c.id === "assets")).toMatchObject({ label: "Resources", count: 2, href: "/assets?part=supplies&stock=attention" });
  });

  it("keeps the list short: four items, then one row for the rest", async () => {
    const result = await getNeedsYouActions(dashboard({ canViewStock: true, stockAlerts: [1, 2, 3, 4, 5, 6].map((n) => alert(n)) }));
    const stock = result.actions.filter((a) => a.id.startsWith("stock-"));
    expect(stock.map((a) => a.id)).toEqual(["stock-item-1", "stock-item-2", "stock-item-3", "stock-item-4", "stock-more"]);
    expect(stock[0]!.href).toBe("/assets?item=item-1");
    expect(stock.at(-1)!.title).toBe("2 more stock items to reorder");
  });

  it("shows nothing to people without stock access", async () => {
    const result = await getNeedsYouActions(dashboard({ canViewStock: false, stockAlerts: [alert(1)] }));
    expect(result.actions.some((a) => a.id.startsWith("stock-"))).toBe(false);
    expect(result.categories.some((c) => c.id === "assets")).toBe(false);
  });
});

describe("stock requests waiting", () => {
  it("adds one row and counts it under Resources, opening the requests", async () => {
    const result = await getNeedsYouActions(dashboard({ stockRequestsWaiting: { total: 2, toIssue: 2, toDecide: [] } }));
    expect(result.actions.find((a) => a.id === "stock-requests")).toMatchObject({ title: "2 stock requests waiting for you", shortTitle: "Give out 2 stock requests", href: "/assets/attention?view=requests" });
    expect(result.categories.find((c) => c.id === "assets")).toMatchObject({ count: 2, href: "/assets/attention?view=requests" });
  });

  it("lists the ones to decide by person, and counts each request once", async () => {
    const toDecide = [{ id: "r1", employeeId: "e1", forName: "Sam Reid", items: "2 × A4 paper", neededBy: null, createdAt: "2026-12-20T10:00:00.000Z" }];
    const result = await getNeedsYouActions(dashboard({ stockRequestsWaiting: { total: 3, toIssue: 1, toDecide } }));
    expect(result.actions.find((a) => a.id === "stockreq-r1")).toMatchObject({
      shortTitle: "Approve Sam Reid's stock request",
      reason: "2 × A4 paper",
      href: "/assets/inventory/requests/r1",
      personName: "Sam Reid",
    });
    expect(result.actions.find((a) => a.id === "stock-requests")).toMatchObject({ shortTitle: "Go through 2 stock requests" });
    expect(result.categories.find((c) => c.id === "assets")).toMatchObject({ count: 3 });
  });
});

describe("asset maintenance due", () => {
  it("adds one row, high when anything is overdue, counted under Resources", async () => {
    const result = await getNeedsYouActions(dashboard({ canViewAssets: true, maintenanceDue: { due: 3, overdue: 1 } }));
    expect(result.actions.find((a) => a.id === "assets-maintenance")).toMatchObject({ reason: "1 overdue, 2 due within 30 days", urgency: "high" });
    expect(result.categories.find((c) => c.id === "assets")).toMatchObject({ count: 3 });
  });

  it("is not shown to people who cannot see assets", async () => {
    const result = await getNeedsYouActions(dashboard({ canViewAssets: false, maintenanceDue: { due: 3, overdue: 1 } }));
    expect(result.actions.find((a) => a.id === "assets-maintenance")).toBeUndefined();
  });
});

describe("Needs you: documents running out", () => {
  const document = {
    kind: "credential" as const, id: "c1", name: "Work permit", number: null, expiryDate: "2027-01-19", daysLeft: 15, createdAt: new Date(),
    employeeId: "e1", employeeNumber: "1", employeeName: "Ana R", firstName: "Ana", positionTitle: "Officer", user: null, hasLogin: true, employeeVisible: true, remindedOn: "2027-01-02",
  };

  it("says whose, when and who was reminded, and opens the form", async () => {
    const result = await getNeedsYouActions(dashboard({ expiringDocuments: [document] }));
    expect(result.actions[0]).toMatchObject({
      title: "Ana R's work permit runs out in 15 days",
      shortTitle: "Ana R's work permit runs out",
      reason: "Officer · 19 Jan 2027 · Ana was reminded 2 Jan 2027",
      href: "/people/documents/expiring?add=credential-c1",
      urgency: "medium",
      actionLabel: "Add new copy",
    });
    expect(result.categories).toEqual([{ id: "documents", label: "Documents", count: 1, href: "/people/documents/expiring" }]);
  });

  it("is urgent once it has run out", async () => {
    const result = await getNeedsYouActions(dashboard({ expiringDocuments: [{ ...document, daysLeft: -7, remindedOn: null }] }));
    expect(result.actions[0]).toMatchObject({ title: "Ana R's work permit ran out 7 days ago", urgency: "high", reason: "Officer · 19 Jan 2027" });
  });
});
