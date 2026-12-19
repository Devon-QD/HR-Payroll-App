"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getRegistryViewer, hasWorkspaceAccess } from "@/src/modules/registry/data/registry-access";
import { addExpenditure, removeExpenditure } from "@/src/modules/registry/services/registry-finance";
import { RegistryError } from "@/src/modules/registry/services/registry-service";

export type FinanceState = { status: "idle" | "success" | "error"; message: string };

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function editor() {
  const viewer = await getRegistryViewer();
  return viewer && viewer.settings.enabled && hasWorkspaceAccess(viewer) && (viewer.canEdit || viewer.canManage) ? viewer : null;
}

const DENIED: FinanceState = { status: "error", message: "You don't have access to record spending. Ask an administrator if you need it." };

export async function addExpenditureAction(_previous: FinanceState, formData: FormData): Promise<FinanceState> {
  const viewer = await editor();
  if (!viewer) return DENIED;
  const recordId = text(formData, "recordId");
  try {
    const warnings = await addExpenditure(
      viewer,
      recordId,
      {
        amount: text(formData, "amount"),
        spentOn: text(formData, "spentOn"),
        description: text(formData, "description"),
        paymentReference: text(formData, "paymentReference") || null,
        reconciled: formData.get("reconciled") === "on",
        requisitionRecordId: text(formData, "requisitionRecordId") || null,
      },
      await getAuditRequestMetadata(formData),
    );
    revalidatePath(`/registry/${recordId}`);
    return { status: "success", message: `Spending recorded.${warnings.length ? ` Note: ${warnings.join(" ")}` : ""}` };
  } catch (error) {
    if (error instanceof RegistryError) return { status: "error", message: error.message };
    throw error;
  }
}

export async function removeExpenditureAction(_previous: FinanceState, formData: FormData): Promise<FinanceState> {
  const viewer = await editor();
  if (!viewer) return DENIED;
  const recordId = text(formData, "recordId");
  try {
    await removeExpenditure(viewer, recordId, text(formData, "expenditureId"), text(formData, "reason"), await getAuditRequestMetadata(formData));
    revalidatePath(`/registry/${recordId}`);
    return { status: "success", message: "Spending entry removed from the totals." };
  } catch (error) {
    if (error instanceof RegistryError) return { status: "error", message: error.message };
    throw error;
  }
}
