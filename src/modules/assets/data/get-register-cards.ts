import "server-only";

import { prisma } from "@/lib/prisma";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { activeGrantWhere } from "@/src/modules/assets/authz/get-asset-access";
import { getAssetRegisters, NO_REGISTER } from "@/src/modules/assets/data/get-asset-registers";
import { getCountList } from "@/src/modules/assets/data/get-count-list";
import type { RegisterSupply } from "@/src/modules/assets/data/get-register-supplies";
import { simpleRegisterGrant } from "@/src/modules/assets/lib/asset-registers";
import { managersText, registerNote, type RegisterNote } from "@/src/modules/assets/lib/register-cards";
import type { InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";

export type RegisterOverviewCard = { id: string; code: string | null; name: string; managers: string; equipment: number; supplies: number; note: RegisterNote };

/** Each register this person looks after: how much is in it, who manages it, and the one thing to do. */
export async function getRegisterCards(access: AssetAccess, stock: InventoryAccess | null, supplies: readonly RegisterSupply[]): Promise<RegisterOverviewCard[]> {
  const [registers, grants, counts] = await Promise.all([
    getAssetRegisters(access, undefined),
    prisma.assetAccessGrant.findMany({
      where: { organizationId: access.organizationId, ...activeGrantWhere(new Date()), OR: [{ userId: { not: null }, user: { isActive: true } }, { subjectDepartmentId: { not: null } }] },
      orderBy: { createdAt: "asc" },
      include: { user: { select: { firstName: true, lastName: true } }, subjectDepartment: { select: { name: true } } },
    }),
    getCountList(access.organizationId, stock, access),
  ]);
  const managers = new Map<string, string[]>();
  for (const grant of grants) {
    const simple = simpleRegisterGrant({ ...grant, subjectKind: grant.userId ? "user" : "department" });
    const name = grant.user ? `${grant.user.firstName} ${grant.user.lastName}`.trim() : grant.subjectDepartment?.name;
    if (simple?.level === "MANAGE" && name) managers.set(simple.groupId, [...(managers.get(simple.groupId) ?? []), name]);
  }
  return registers.tabs
    .filter((tab) => tab.id !== NO_REGISTER)
    .map((tab) => {
      const own = supplies.filter((item) => item.registerId === tab.id);
      return {
        id: tab.id,
        code: tab.code,
        name: tab.name,
        managers: managersText(managers.get(tab.id) ?? []),
        equipment: tab.count,
        supplies: own.length,
        note: registerNote(
          tab.id,
          own.map((item) => ({ id: item.id, name: item.name, stock: item.stock, onTheWay: item.onTheWay, left: quantityLabel(item.available, item.unit), suggested: item.suggested })),
          counts.due.filter((row) => row.registerId === tab.id),
        ),
      };
    });
}
