"use server";

import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { previewLeaveRequestRoute } from "@/src/modules/hr/actions/preview-leave-request-route";
import { readSimulation, type SimulationResult } from "@/src/modules/hr/lib/leave-simulation";
import { simulateLeave, SimulationRefused } from "@/src/modules/hr/services/simulate-leave";

export type TryLeaveState = { status: "idle" | "error" | "success"; message: string; result?: SimulationResult };

/** Settings → Try a leave policy. Reads only: nothing is saved, sent or changed. */
export async function tryLeavePolicy(_previous: TryLeaveState, formData: FormData): Promise<TryLeaveState> {
  const fail = (message: string): TryLeaveState => ({ status: "error", message });
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return fail(actor.message);
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return fail("We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more.");
  const input = readSimulation((key) => {
    const value = formData.get(key);
    return typeof value === "string" ? value.trim() : "";
  });
  if (typeof input === "string") return fail(input);
  try {
    const { category, daysForRoute, ...result } = await simulateLeave(organizationId, input);
    const routeFor = input.subject.kind === "PERSON" ? input.subject.employeeId : input.subject.routeLikeEmployeeId;
    let route: SimulationResult["route"] = { name: null, message: "Choose a real person's reporting line to see who would approve.", steps: [] };
    if (routeFor) {
      const preview = await previewLeaveRequestRoute({ employeeId: routeFor, leaveTypeCategory: category, leaveTypeId: input.leaveTypeId, days: daysForRoute, mode: "onBehalf" });
      route = { name: preview.ok ? preview.pipelineKind : null, message: preview.ok ? null : preview.message, steps: preview.steps.map((step) => ({ label: step.stepLabel, who: step.assigneeDisplay })) };
    }
    return { status: "success", message: "", result: { ...result, route } };
  } catch (error) {
    if (error instanceof SimulationRefused) return fail(error.message);
    console.error("Unable to try the leave policy:", error);
    return fail("We couldn't work this out. Nothing was changed. Try again, or tell an administrator what you entered.");
  }
}
