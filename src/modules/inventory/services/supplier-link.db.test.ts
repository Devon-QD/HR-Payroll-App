/** Shared supplier link, against a THROW-AWAY database. */
import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("supplier link (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let link: typeof import("./supplier-link");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    link = await import("./supplier-link");
  });

  it("reuses a supplier whatever the case or spacing, adds a new one once, and ignores blanks", async () => {
    const org = await prisma.organization.create({ data: { name: `Supplier test ${Date.now()}`, code: `SL${Date.now()}` } });
    const massy = await prisma.inventorySupplier.create({ data: { organizationId: org.id, name: "Massy Technologies", notes: "kept" } });
    const id = (name: string | null) => prisma.$transaction((tx) => link.supplierIdFor(tx, org.id, name));

    expect(await id("  massy   technologies ")).toBe(massy.id);
    expect(await id(null)).toBeNull();
    expect(await id("   ")).toBeNull();
    const dell = await id("Dell");
    expect(dell).not.toBe(massy.id);
    expect(await id("DELL")).toBe(dell);
    expect(await prisma.inventorySupplier.count({ where: { organizationId: org.id } })).toBe(2);
    expect((await prisma.inventorySupplier.findUniqueOrThrow({ where: { id: massy.id } })).notes).toBe("kept");
    expect(await link.listSupplierNames(org.id)).toEqual(["Dell", "Massy Technologies"]);
  });
});
