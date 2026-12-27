import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import {
  LeaveRequestForm,
  type LeaveRequestCorrection,
} from "@/src/modules/hr/components/leave-request-form";
import { getStoredLeaveEvent } from "@/src/modules/hr/data/leave-event-access";
import { getSelfNewLeaveRequestData } from "@/src/modules/hr/data/get-new-leave-request-data";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { leaveFormDates } from "@/src/modules/hr/lib/leave-form-dates";
import { requiresEmployeeFile } from "@/src/modules/hr/lib/workforce-category";

export const metadata: Metadata = {
  title: "Request leave",
};

export const dynamic = "force-dynamic";

/** The caller's own request, returned for correction, to prefill the form. */
async function loadCorrection(
  leaveRequestId: string | undefined,
  employeeId: string,
): Promise<LeaveRequestCorrection | null> {
  if (!leaveRequestId) return null;
  const returned = await prisma.leaveRequest.findFirst({
    where: { id: leaveRequestId, employeeId, status: "RETURNED" },
    select: {
      id: true,
      requestNumber: true,
      leaveTypeId: true,
      contractId: true,
      startDate: true,
      endDate: true,
      reason: true,
      employeeComment: true,
      coverEmployeeId: true,
      finalDecisionComment: true,
      injuryReport: { select: { details: true } },
    },
  });
  if (!returned) return null;
  const event = await getStoredLeaveEvent(returned.id);
  return {
    fromLeaveRequestId: returned.id,
    requestNumber: returned.requestNumber,
    leaveTypeId: returned.leaveTypeId,
    contractId: returned.contractId,
    startDate: returned.startDate.toISOString().slice(0, 10),
    endDate: returned.endDate.toISOString().slice(0, 10),
    reason: returned.reason,
    employeeComment: returned.employeeComment,
    coverEmployeeId: returned.coverEmployeeId,
    returnComment: returned.finalDecisionComment,
    workInjury: returned.injuryReport && { details: returned.injuryReport.details ?? "" },
    event: event && { key: event.kind.key, relationship: event.relationship ?? "", eventDate: event.eventDate ?? "", note: event.note ?? "" },
  };
}

export default async function NewSelfLeaveRequestPage({
  searchParams,
}: {
  searchParams: Promise<{ correct?: string; from?: string; to?: string }>;
}) {
  const { correct, ...days } = await searchParams;
  const capabilities = await requireAuthenticatedCapabilities();

  if (!capabilities.can("leave.request")) {
    notFound();
  }

  if (!capabilities.employeeId) {
    redirect("/me");
  }

  const user = await getCurrentUser();
  if (!requiresEmployeeFile(user?.employee?.workforceCategory)) {
    redirect("/me");
  }

  const correction = await loadCorrection(correct, capabilities.employeeId);
  const data = await getSelfNewLeaveRequestData({ keepLeaveTypeId: correction?.leaveTypeId });

  if (!data) {
    notFound();
  }

  return <LeaveRequestForm data={data} correction={correction} dates={leaveFormDates(days)} />;
}
