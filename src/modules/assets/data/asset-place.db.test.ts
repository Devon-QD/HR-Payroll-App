/** The trigger against a THROW-AWAY migrated database. Skipped unless HR_TEST_DATABASE_URL is set. */
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("where an asset has been (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let overview: typeof import("./get-asset-overview");
  let place: typeof import("../lib/asset-place");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    overview = await import("./get-asset-overview");
    place = await import("../lib/asset-place");
  });

  async function ready() {
    const stamp = `${Date.now()}${Math.round(Math.random() * 1e6)}`;
    const organizationId = (await prisma.organization.create({ data: { name: `Place ${stamp}`, code: `P${stamp}` } })).id;
    const user = await prisma.user.create({ data: { organizationId, email: `p-${stamp}@example.test`, firstName: "Pat", lastName: "Mover" } as never });
    const loc = (name: string) => prisma.location.create({ data: { organizationId, code: `${name}${stamp}`, name, locationType: "OFFICE" } });
    const [a, b] = [await loc("A"), await loc("B")];
    const asset = await prisma.$transaction(async (tx) => {
      await place.noteAssetMove(tx, user.id, "NEW");
      return tx.asset.create({ data: { organizationId, assetNumber: `P${stamp}`, assetType: "PRINTER", category: "OFFICE_EQUIPMENT", locationId: a.id } as never });
    });
    const move = (locationId: string | null) => prisma.asset.update({ where: { id: asset.id }, data: { locationId } });
    const history = async () =>
      overview.loadAssetPlaceHistory(organizationId, asset.id, (await prisma.asset.findUniqueOrThrow({ where: { id: asset.id } })).locationId);
    return { organizationId, user, a, b, asset, move, history };
  }

  it("keeps one row per move, with who and when, and none for other edits", async () => {
    const t = await ready();
    await prisma.asset.update({ where: { id: t.asset.id }, data: { notes: "x", locationId: t.a.id } });
    await prisma.$transaction(async (tx) => {
      await place.noteAssetMove(tx, t.user.id, "EDIT");
      await tx.asset.updateMany({ where: { id: t.asset.id }, data: { locationId: t.b.id } });
    });
    const h = await t.history();
    expect(h.startedAt).toBe("A");
    expect(h.moves).toHaveLength(1);
    expect(h.moves[0]).toMatchObject({ from: "A", to: "B", by: "Pat Mover" });
    expect(Math.abs(Date.parse(h.moves[0].at) - Date.now())).toBeLessThan(60_000);
  });

  it("does not carry who moved it into the next change", async () => {
    const t = await ready();
    await t.move(t.b.id);
    expect((await t.history()).moves[0].by).toBeNull();
  });

  it("treats joining two records of a place as no move", async () => {
    const t = await ready();
    await prisma.$transaction(async (tx) => {
      await place.noteAssetMove(tx, t.user.id, "MERGE");
      await tx.asset.updateMany({ where: { locationId: t.a.id }, data: { locationId: t.b.id } });
    });
    expect((await t.history()).moves).toEqual([]);
  });

  it("lets a place be deleted, and keeps its name", async () => {
    const t = await ready();
    await t.move(t.b.id);
    await prisma.location.delete({ where: { id: t.b.id } });
    const h = await t.history();
    expect(h.moves.map((m) => [m.from, m.to, m.source])).toEqual([["B", null, "PLACE_DELETED"], ["A", "B", "EDIT"]]);
  });

  it("goes with the asset when it is deleted, and undoes with its change", async () => {
    const t = await ready();
    await prisma.$transaction(async (tx) => {
      await tx.asset.update({ where: { id: t.asset.id }, data: { locationId: t.b.id } });
      throw new Error("undo");
    }).catch(() => undefined);
    expect((await t.history()).moves).toEqual([]);
    await prisma.asset.delete({ where: { id: t.asset.id } });
    expect(await prisma.assetPlaceChange.count({ where: { assetId: t.asset.id } })).toBe(0);
  });
});
