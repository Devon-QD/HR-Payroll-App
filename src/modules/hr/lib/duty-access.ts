import type { DutyViewer } from "@/src/modules/hr/lib/duty-sign-off";

/** Who acts for HR on a form: leave managers for leave, contract managers for contracts. */
export const dutyHrPermissions = (kind: string) => (kind === "LEAVE" ? (["leave.manage", "people.manage"] as const) : (["people.manage", "contracts.manage"] as const));

export const dutyViewer = (who: { userId: string; employeeId: string | null; canAny: (...codes: string[]) => boolean }, kind: string): DutyViewer => ({ userId: who.userId, employeeId: who.employeeId, isHr: who.canAny(...dutyHrPermissions(kind)) });
