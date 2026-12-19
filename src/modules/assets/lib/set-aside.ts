/** Assets kept for someone joining: who may set one aside, and who may then be given it. */

export const STARTER_CASE_STATUSES = ["OPEN", "READY"] as const;

/** Only an available asset, not part of a kit, can be set aside. */
export function setAsideRefusal(asset: { status: string; parentAssetId: string | null; setAsideForEmployeeId: string | null }, employeeId: string): string | null {
  if (asset.parentAssetId) return "Set aside the asset this is part of instead.";
  if (asset.status !== "AVAILABLE") return "Only an available asset can be set aside.";
  if (asset.setAsideForEmployeeId === employeeId) return "It is already set aside for them.";
  if (asset.setAsideForEmployeeId) return "It is set aside for someone else. Stop that first.";
  return null;
}

/** Assigning a set-aside asset: only to the person it is kept for. */
export function assignSetAsideRefusal(
  asset: { setAsideForEmployeeId: string | null },
  assignee: { kind: string; employeeId: string | null },
  keptForName: string | null,
): string | null {
  if (!asset.setAsideForEmployeeId) return null;
  if (assignee.kind === "employee" && assignee.employeeId === asset.setAsideForEmployeeId) return null;
  return `This asset is set aside for ${keptForName ?? "someone joining"}. Stop setting it aside first, or assign it to them.`;
}
