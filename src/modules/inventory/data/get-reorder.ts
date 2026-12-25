import "server-only";

import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getRegister } from "@/src/modules/inventory/data/get-inventory";
import { reorderIds, reorderText } from "@/src/modules/inventory/lib/reorder";
import { getGenerateSetup } from "@/src/modules/registry/data/get-registry";
import { getRegistryViewer } from "@/src/modules/registry/data/registry-access";

/** The requisition type this person may issue, or null when they can't raise one. */
export async function getRequisitionTypeId(): Promise<string | null> {
  const [viewer, enabled] = await Promise.all([getRegistryViewer(), isFeatureEnabled("registry")]);
  if (!viewer?.canGenerate || !enabled) return null;
  const setup = await getGenerateSetup(viewer);
  const issuable = new Set(setup.issuableTypeIds);
  return setup.types.find((type) => issuable.has(type.id) && setup.kindByTypeId[type.id] === "REQUISITION")?.id ?? null;
}

/** Subject and description for a requisition started from low stock. Only for people who see stock. */
export async function getReorderStart(organizationId: string, value: string | undefined): Promise<{ subject: string; description: string } | null> {
  const ids = reorderIds(value);
  if (ids.length === 0 || !(await getUserCapabilities())?.can("inventory.view")) return null;
  const { rows } = await getRegister(organizationId);
  return reorderText(rows.filter((row) => ids.includes(row.id)));
}
