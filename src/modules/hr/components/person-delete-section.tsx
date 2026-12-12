import { DeletePersonPanel } from "@/src/modules/hr/components/delete-person-panel";
import { checkPersonDelete } from "@/src/modules/hr/services/delete-person";

/**
 * Server part of "Made in error?" on a person's record. Renders nothing for
 * viewers without people.manage or while Settings → Security switches is off,
 * like the case, help request and expense claim panels.
 */
export async function PersonDeleteSection({
  employeeId,
  organizationId,
  viewer,
}: {
  employeeId: string;
  organizationId: string;
  viewer: { userId: string; employeeId: string | null; permissions: string[] };
}) {
  const canManagePeople = viewer.permissions.includes("people.manage");
  if (!canManagePeople) return null;
  const check = await checkPersonDelete(employeeId, organizationId, {
    userId: viewer.userId,
    employeeId: viewer.employeeId,
    canManagePeople,
  });
  if (!check) return null;
  const { decision, employee } = check;
  if (!decision.ok && (decision.reason === "deletion-off" || decision.reason === "no-permission" || decision.reason === "already-deleted")) {
    return null;
  }
  return (
    <DeletePersonPanel
      employeeId={employee.id}
      displayName={employee.displayName}
      employeeNumber={employee.workforceCategory === "BOARD" ? null : employee.employeeNumber}
      blockedMessage={decision.ok ? null : decision.message}
    />
  );
}
