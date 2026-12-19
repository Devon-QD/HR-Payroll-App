/**
 * The Deploy form: one row per shelf machine, named `row.<assetId>.<field>`.
 * A row is sent when its "deploy" box is ticked. Department "" keeps the
 * machine's own department.
 */

export type DeployRowInput = {
  assetId: string;
  kind: "employee" | "location";
  employeeId: string | null;
  locationId: string | null;
  /** Undefined = keep the machine's department. */
  departmentId: string | undefined;
};

export type ParsedDeploy = { ok: true; rows: DeployRowInput[]; assignedAt: Date; notes: string | null } | { ok: false; message: string };

export const DEPLOY_MAX = 100;

const value = (formData: FormData, key: string): string => {
  const v = formData.get(key);
  return typeof v === "string" ? v.trim() : "";
};

export function parseDeployRows(formData: FormData): ParsedDeploy {
  const ids = new Set<string>();
  for (const key of formData.keys()) {
    const m = /^row\.([^.]+)\.on$/.exec(key);
    if (m && value(formData, key)) ids.add(m[1]);
  }
  if (ids.size === 0) return { ok: false, message: "Tick at least one machine to deploy." };
  if (ids.size > DEPLOY_MAX) return { ok: false, message: `Deploy at most ${DEPLOY_MAX} at once.` };

  const day = value(formData, "assignedAt");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, message: "Enter the date they were deployed." };
  const assignedAt = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(assignedAt.getTime())) return { ok: false, message: "Enter the date they were deployed." };

  const rows: DeployRowInput[] = [];
  for (const assetId of ids) {
    const kind = value(formData, `row.${assetId}.kind`) === "location" ? "location" : "employee";
    const employeeId = kind === "employee" ? value(formData, `row.${assetId}.employeeId`) || null : null;
    const locationId = kind === "location" ? value(formData, `row.${assetId}.locationId`) || null : null;
    if (kind === "employee" && !employeeId) return { ok: false, message: "Choose a person for every ticked machine, or untick it." };
    if (kind === "location" && !locationId) return { ok: false, message: "Choose a place for every ticked machine, or untick it." };
    const department = value(formData, `row.${assetId}.departmentId`);
    rows.push({ assetId, kind, employeeId, locationId, departmentId: department ? department : undefined });
  }
  const notes = value(formData, "notes").slice(0, 2000) || null;
  return { ok: true, rows, assignedAt, notes };
}
