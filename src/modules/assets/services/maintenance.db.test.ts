/** Asset maintenance, against a THROW-AWAY database. */
import { beforeAll, describe, expect, it, vi } from "vitest";

const sent: { title: string; relatedId?: string | null }[] = [];
vi.mock("@/src/modules/notifications/services/create-system-notification", () => ({
  createSystemNotification: async (n: { title: string; relatedId?: string; relatedType?: string; message: string }) => {
    sent.push(n);
    const { prisma } = await import("@/lib/prisma");
    await prisma.notification.create({ data: { title: n.title, message: n.message, severity: "INFORMATION", relatedType: n.relatedType, relatedId: n.relatedId, moduleKey: "assets" } });
  },
}));
vi.mock("@/src/modules/notifications/lib/resolve-notification-recipients", () => ({
  resolveRecipientsByPermissions: async () => [{ userId: null, email: "x@example.test", name: "Asset officer" }],
}));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("asset maintenance (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let svc: typeof import("./maintenance");
  let job: typeof import("./notify-maintenance-due");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    svc = await import("./maintenance");
    job = await import("./notify-maintenance-due");
  });

  async function ready() {
    const stamp = `${Date.now()}${Math.round(Math.random() * 1e6)}`;
    const org = await prisma.organization.create({ data: { name: `Maint ${stamp}`, code: `M${stamp}` } });
    const user = await prisma.user.create({ data: { email: `m${stamp}@example.test`, firstName: "Asset", lastName: "Officer", organizationId: org.id } as never });
    const asset = await prisma.asset.create({ data: { organizationId: org.id, assetNumber: `A-${stamp}` } });
    return { org, asset, actor: { organizationId: org.id, userId: user.id } };
  }
  const due = async (id: string) => (await prisma.assetMaintenanceSchedule.findUniqueOrThrow({ where: { id } })).nextDueOn.toISOString().slice(0, 10);

  it("a visit for a schedule moves it on from the visit; deleting the visit keeps the date; costs and supplier are kept", async () => {
    const t = await ready();
    expect(await svc.addSchedule(t.actor, t.asset.id, { title: "Service", everyMonths: 6, nextDueOn: "2026-12-01" })).toMatchObject({ ok: true });
    const schedule = await prisma.assetMaintenanceSchedule.findFirstOrThrow({ where: { assetId: t.asset.id } });
    const visit = { kind: "SERVICE" as const, title: "Six-month service", performedOn: "2026-12-10", cost: 450, supplierName: "Massy Technologies", reference: "JC-1", notes: null };
    expect(await svc.recordVisit(t.actor, t.asset.id, { ...visit, scheduleId: schedule.id })).toMatchObject({ ok: true });
    expect(await due(schedule.id)).toBe("2027-06-10");
    const saved = await prisma.assetMaintenance.findFirstOrThrow({ where: { assetId: t.asset.id }, include: { supplier: true } });
    expect(saved.supplier?.name).toBe("Massy Technologies");
    expect(Number(saved.cost)).toBe(450);

    expect(await svc.deleteVisit(t.actor, saved.id)).toMatchObject({ ok: true });
    expect(await due(schedule.id)).toBe("2027-06-10");
    expect(await prisma.auditEvent.count({ where: { organizationId: t.org.id, entityType: "AssetMaintenance" } })).toBe(3);
  });

  it("another organisation's asset or schedule is refused", async () => {
    const a = await ready();
    const b = await ready();
    expect(await svc.addSchedule(b.actor, a.asset.id, { title: "X", everyMonths: 1, nextDueOn: "2027-01-01" })).toMatchObject({ ok: false });
    await svc.addSchedule(a.actor, a.asset.id, { title: "Check", everyMonths: 1, nextDueOn: "2027-01-01" });
    const s = await prisma.assetMaintenanceSchedule.findFirstOrThrow({ where: { assetId: a.asset.id } });
    expect(await svc.deleteSchedule(b.actor, s.id)).toMatchObject({ ok: false });
    expect(await svc.recordVisit(a.actor, a.asset.id, { kind: "REPAIR", title: "Fix", performedOn: "2026-12-01", cost: null, supplierName: null, reference: null, notes: null, scheduleId: "nope" })).toMatchObject({ ok: false });
  });

  it("reminds once due within a week, once more when overdue, and again after the schedule moves", async () => {
    const t = await ready();
    await svc.addSchedule(t.actor, t.asset.id, { title: "Filter change", everyMonths: 3, nextDueOn: "2026-12-22" });
    const s = await prisma.assetMaintenanceSchedule.findFirstOrThrow({ where: { assetId: t.asset.id } });
    const mine = () => sent.filter((n) => n.relatedId === s.id).map((n) => n.title.split(":")[0]);

    await job.notifyMaintenanceDue("2026-12-10");
    expect(mine()).toEqual([]);
    await job.notifyMaintenanceDue("2026-12-19");
    await job.notifyMaintenanceDue("2026-12-20");
    expect(mine()).toEqual(["Maintenance due"]);
    await job.notifyMaintenanceDue("2026-12-23");
    await job.notifyMaintenanceDue("2026-12-24");
    expect(mine()).toEqual(["Maintenance due", "Maintenance overdue"]);
    await svc.recordVisit(t.actor, t.asset.id, { kind: "SERVICE", title: "Changed", performedOn: "2026-12-24", cost: null, supplierName: null, reference: null, notes: null, scheduleId: s.id });
    await job.notifyMaintenanceDue("2027-03-20");
    expect(mine()).toEqual(["Maintenance due", "Maintenance overdue", "Maintenance due"]);
  });
});
