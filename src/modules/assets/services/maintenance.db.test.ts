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

  it("a vehicle's service is due by distance or date, and its odometer only goes up", async () => {
    const t = await ready();
    const service = { kind: "SERVICE" as const, title: "Service", cost: 900, supplierName: null, reference: null, notes: null, scheduleId: null, next: { everyKm: 5000, everyMonths: 6 } };
    const one = () => prisma.assetMaintenanceSchedule.findFirstOrThrow({ where: { assetId: t.asset.id } });
    expect(await svc.recordReading(t.actor, t.asset.id, 40_000, "2026-11-01")).toMatchObject({ ok: true });
    expect(await svc.recordVisit(t.actor, t.asset.id, { ...service, performedOn: "2026-12-10" })).toMatchObject({ ok: false });
    expect(await svc.recordVisit(t.actor, t.asset.id, { ...service, performedOn: "2026-12-10", km: 39_000 })).toMatchObject({ ok: false });
    // Nothing half-saved by a refusal.
    expect(await prisma.assetMaintenance.count({ where: { assetId: t.asset.id } })).toBe(0);
    expect(await prisma.assetMaintenanceSchedule.count({ where: { assetId: t.asset.id } })).toBe(0);

    expect(await svc.recordVisit(t.actor, t.asset.id, { ...service, performedOn: "2026-12-10", km: 42_000 })).toMatchObject({ ok: true });
    expect(await one()).toMatchObject({ title: "Service", everyKm: 5000, nextDueKm: 47_000, everyMonths: 6 });
    expect(await due((await one()).id)).toBe("2027-06-10");

    // A mistyped reading is put right, and the service set from it moves too.
    const wrong = await prisma.assetOdometerReading.findFirstOrThrow({ where: { assetId: t.asset.id, km: 42_000 } });
    expect(await svc.correctReading(t.actor, wrong.id, 39_999)).toMatchObject({ ok: false });
    expect(await svc.correctReading(t.actor, wrong.id, 42_500)).toMatchObject({ ok: true });
    expect((await one()).nextDueKm).toBe(47_500);

    // Close by distance long before the date: one reminder, then one more once past it.
    const mine = async () => { const id = (await one()).id; return sent.filter((n) => n.relatedId === id).map((n) => n.title.split(":")[0]); };
    await svc.recordReading(t.actor, t.asset.id, 46_000, "2026-12-18");
    await job.notifyMaintenanceDue("2026-12-18");
    expect(await mine()).toEqual([]);
    await svc.recordReading(t.actor, t.asset.id, 47_100, "2026-12-19");
    await job.notifyMaintenanceDue("2026-12-19");
    await job.notifyMaintenanceDue("2026-12-20");
    expect(await mine()).toEqual(["Maintenance due"]);
    await svc.recordReading(t.actor, t.asset.id, 47_600, "2026-12-21");
    await job.notifyMaintenanceDue("2026-12-21");
    expect(await mine()).toEqual(["Maintenance due", "Maintenance overdue"]);

    // The next service moves the same schedule on; one written up late does not move it back.
    await svc.recordVisit(t.actor, t.asset.id, { ...service, performedOn: "2026-12-22", km: 47_700, next: { everyKm: 10_000, everyMonths: 12 } });
    expect(await one()).toMatchObject({ everyKm: 10_000, nextDueKm: 57_700, everyMonths: 12 });
    await svc.recordVisit(t.actor, t.asset.id, { ...service, performedOn: "2026-11-20", km: 41_000 });
    expect(await one()).toMatchObject({ everyKm: 10_000, nextDueKm: 57_700 });

    // Deleting a service takes its reading with it.
    const last = await prisma.assetMaintenance.findFirstOrThrow({ where: { assetId: t.asset.id }, orderBy: { performedOn: "desc" } });
    await svc.deleteVisit(t.actor, last.id);
    expect(await prisma.assetOdometerReading.count({ where: { assetId: t.asset.id, km: 47_700 } })).toBe(0);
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
