/** Sightings against a THROW-AWAY migrated database. Skipped unless HR_TEST_DATABASE_URL is set. */
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("seeing assets (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let service: typeof import("./record-sightings");
  let seen: typeof import("../data/get-last-seen");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    service = await import("./record-sightings");
    seen = await import("../data/get-last-seen");
  });

  async function ready() {
    const stamp = `${Date.now()}${Math.round(Math.random() * 1e6)}`;
    const organizationId = (await prisma.organization.create({ data: { name: `Seen ${stamp}`, code: `S${stamp}` } })).id;
    const user = await prisma.user.create({ data: { organizationId, email: `s-${stamp}@example.test`, firstName: "See", lastName: "Er" } as never });
    const loc = (name: string) => prisma.location.create({ data: { organizationId, code: `${name}${stamp}`, name, locationType: "OFFICE" } });
    const [a, b] = [await loc("A"), await loc("B")];
    const old = new Date("2020-01-01T00:00:00Z");
    const asset = (n: number, data: object = {}) =>
      prisma.asset.create({ data: { organizationId, assetNumber: `S${n}-${stamp}`, assetType: "PRINTER", category: "OFFICE_EQUIPMENT", createdAt: old, ...data } as never });
    return { organizationId, user, a, b, asset, by: { userId: user.id, organizationId, audit: { ipAddress: null, userAgent: null, clientHostName: null } } };
  }

  it("lists what nobody has seen, and drops it once seen", async () => {
    const t = await ready();
    const [quiet, retired, fresh] = [await t.asset(1), await t.asset(2, { status: "RETIRED" }), await t.asset(3, { createdAt: new Date() })];
    expect(await seen.listNotSeenIds(t.organizationId)).toEqual([quiet.id]);
    expect(await seen.loadLastSeen([retired.id, fresh.id])).toEqual(new Map());
    await service.recordSeen(t.by, quiet);
    expect(await seen.listNotSeenIds(t.organizationId)).toEqual([]);
    expect((await seen.loadLastSeen([quiet.id])).get(quiet.id)).toMatchObject({ how: "SEEN" });
  });

  it("counts giving out as seen, and not a verification that found it missing", async () => {
    const t = await ready();
    const [given, missing] = [await t.asset(1), await t.asset(2)];
    await prisma.assetAssignment.create({ data: { organizationId: t.organizationId, assetId: given.id, locationId: t.a.id, assignedAt: new Date() } });
    const campaign = await prisma.assetVerificationCampaign.create({ data: { organizationId: t.organizationId, name: "Check" } });
    await prisma.assetVerificationLine.create({
      data: { organizationId: t.organizationId, campaignId: campaign.id, assetId: missing.id, snapshotAssetNumber: missing.assetNumber, snapshotStatus: "AVAILABLE", snapshotCondition: "GOOD", observation: "MISSING", observedAt: new Date() },
    });
    expect(await seen.listNotSeenIds(t.organizationId)).toEqual([missing.id]);
    expect((await seen.loadLastSeen([given.id])).get(given.id)?.how).toBe("GIVEN");
  });

  it("checks a place: what turned up moves there, with its history", async () => {
    const t = await ready();
    const [here, stray] = [await t.asset(1, { locationId: t.a.id }), await t.asset(2, { locationId: t.b.id })];
    const saved = await service.recordPlaceCheck(t.by, t.a, { seen: [{ id: here.id, locationId: t.a.id }], move: [stray] });
    expect(saved).toEqual({ seen: 2, moved: 1 });
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: stray.id } })).locationId).toBe(t.a.id);
    expect(await prisma.assetPlaceChange.findFirstOrThrow({ where: { assetId: stray.id, fromLocationId: t.b.id } })).toMatchObject({ toLocationId: t.a.id, changedByUserId: t.user.id });
    expect(await prisma.assetSighting.count({ where: { assetId: { in: [here.id, stray.id] }, locationId: t.a.id } })).toBe(2);
  });

  it("saves nothing when a found asset was given out meanwhile", async () => {
    const t = await ready();
    const [here, stray] = [await t.asset(1, { locationId: t.a.id }), await t.asset(2, { locationId: t.b.id })];
    await prisma.asset.update({ where: { id: stray.id }, data: { status: "ASSIGNED" } });
    await expect(service.recordPlaceCheck(t.by, t.a, { seen: [{ id: here.id, locationId: t.a.id }], move: [stray] })).rejects.toBeInstanceOf(service.PlaceCheckChanged);
    expect(await prisma.assetSighting.count({ where: { assetId: here.id } })).toBe(0);
  });
});
