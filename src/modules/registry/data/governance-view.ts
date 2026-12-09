import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import type { ActionView } from "@/src/modules/registry/components/registry-governance-ui";
import { ACTION_STATUS_LABELS } from "@/src/modules/registry/lib/registry-rules";
import type { ActionRow } from "@/src/modules/registry/services/registry-governance";

/** Names for people and departments, by id. */
export async function ownerNames(organizationId: string, userIds: (string | null)[], departmentIds: (string | null)[]) {
  const users = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  const departments = [...new Set(departmentIds.filter((id): id is string => Boolean(id)))];
  const [userRows, departmentRows] = await Promise.all([
    users.length ? prisma.user.findMany({ where: { id: { in: users }, organizationId }, select: { id: true, firstName: true, lastName: true } }) : [],
    departments.length ? prisma.department.findMany({ where: { id: { in: departments }, organizationId }, select: { id: true, name: true } }) : [],
  ]);
  return {
    user: new Map(userRows.map((row) => [row.id, `${row.firstName} ${row.lastName}`.trim()])),
    department: new Map(departmentRows.map((row) => [row.id, row.name])),
  };
}

export async function toActionViews(organizationId: string, rows: ActionRow[]): Promise<ActionView[]> {
  const names = await ownerNames(
    organizationId,
    rows.map((row) => row.ownerUserId),
    rows.map((row) => row.ownerDepartmentId),
  );
  return rows.map((row) => {
    const owner =
      [row.ownerUserId ? names.user.get(row.ownerUserId) ?? "Former user" : null, row.ownerDepartmentId ? names.department.get(row.ownerDepartmentId) : null]
        .filter(Boolean)
        .join(" · ") || "No owner";
    return {
      id: row.id,
      title: row.title,
      details: row.details,
      status: row.status,
      statusLabel: ACTION_STATUS_LABELS[row.status],
      progress: row.progress,
      progressNote: row.progressNote,
      evidenceNote: row.evidenceNote,
      owner,
      ownerUserId: row.ownerUserId,
      due: row.dueDate ? formatDisplayDate(row.dueDate) : null,
      dueValue: row.dueDate ? row.dueDate.toISOString().slice(0, 10) : "",
      overdue: row.overdue,
      closedNote:
        row.status === "DONE" && row.completedAt
          ? `Completed ${formatDisplayDate(row.completedAt)}`
          : row.status === "CANCELLED"
            ? `Cancelled: ${row.cancelReason ?? ""}`
            : null,
      record: row.record,
      canUpdate: row.canUpdate,
      canManage: row.canManage,
    };
  });
}
