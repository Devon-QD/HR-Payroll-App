"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { entersAnyAsset } from "@/src/modules/assets/authz/asset-draft-access";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { INVENTORY_DENIED, requireStockActor } from "@/src/modules/inventory/data/inventory-access";
import { fail, FormError, text, type InventoryFormState } from "@/src/modules/inventory/lib/form-state";
import { isWithin } from "@/src/modules/inventory/lib/stock-registers";
import { setLineClosed } from "@/src/modules/inventory/services/order-receipts";

/** "The rest isn't coming" on one line of an order, and undoing that. */
export async function closeOrderLine(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  try {
    const lineId = text(formData, "lineId", 40);
    const closed = formData.get("closed") === "1";
    const organizationId = await getSessionOrganizationId();
    const line = lineId && organizationId
      ? await prisma.registryRequisitionLine.findFirst({
          where: { id: lineId, requisition: { organizationId } },
          select: { id: true, recordId: true, isEquipment: true, inventoryItem: { select: { categoryId: true } } },
        })
      : null;
    if (!line || !organizationId) throw new FormError("We couldn't find this line. Refresh the page and try again.");
    let userId: string;
    if (line.inventoryItem) {
      const gate = await requireStockActor("inventory.receive");
      if (!gate.ok) return { status: "error", message: gate.message };
      if (!isWithin(gate.within, line.inventoryItem.categoryId)) return { status: "error", message: INVENTORY_DENIED };
      userId = gate.userId;
    } else {
      const access = await getAssetAccess();
      if (!line.isEquipment || !access || !entersAnyAsset(access)) return { status: "error", message: "You don't have access to receive equipment. Ask an administrator if you need it." };
      userId = access.capabilities.userId;
    }
    const metadata = await getAuditRequestMetadata(formData);
    await prisma.$transaction(async (tx) => {
      const { reference, name } = await setLineClosed(tx, { organizationId, userId, lineId: line.id, recordId: line.recordId, closed });
      await recordAuditEvent(tx, {
        userId,
        organizationId,
        moduleKey: "inventory",
        action: closed ? "CLOSE_ORDER_LINE" : "REOPEN_ORDER_LINE",
        entityType: "RegistryRequisition",
        entityId: line.recordId,
        description: closed ? `${reference}: the rest of ${name} is not coming.` : `${reference}: ${name} is on order again.`,
        ...metadata,
      });
    });
    revalidatePath("/assets", "layout");
    revalidatePath(`/registry/${line.recordId}`);
    revalidatePath(`/registry/approvals/${line.recordId}`);
    return { status: "success", message: closed ? "Taken off what is on order." : "Back on order." };
  } catch (error) {
    return fail(error, "The order could not be changed. Try again.");
  }
}
