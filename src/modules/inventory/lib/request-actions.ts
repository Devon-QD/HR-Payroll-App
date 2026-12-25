import type { NeedsYouAction } from "@/src/core/dashboard/get-needs-you-actions";
import { formatDisplayDate } from "@/src/lib/format";
import { isoDateInTimeZone } from "@/src/lib/today";

/** A stock request as the decision panel shows it, on Stock requests and on the Resources overview. */

type Request = { id: string; forName: string; items: string; createdAt: Date; employeeId: string };
export type RequestStep = "decide" | "give out";

export const askedOn = (request: Pick<Request, "createdAt">) => formatDisplayDate(isoDateInTimeZone(request.createdAt));

/** Decide and Give out are separate runs of the panel's list, so each id says which. */
export const requestActionId = (request: Pick<Request, "id">, step: RequestStep) => `${step === "decide" ? "stockreq" : "stockissue"}-${request.id}`;

export function requestAction(request: Request, step: RequestStep): NeedsYouAction {
  return {
    id: requestActionId(request, step),
    title: step === "decide" ? `${request.forName} asks for stock` : `Give out ${request.forName}'s stock`,
    reason: `${request.items} · asked ${askedOn(request)}`,
    href: `/assets/inventory/requests/${request.id}`,
    urgency: "medium",
    category: "assets",
    actionLabel: step === "decide" ? "Decide" : "Give out",
    employeeId: request.employeeId,
    personName: request.forName,
  };
}
