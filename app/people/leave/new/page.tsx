import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { LeaveRequestForm } from "@/src/modules/hr/components/leave-request-form";
import { OnBehalfLeaveEmployeePicker } from "@/src/modules/hr/components/on-behalf-leave-employee-picker";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import {
  searchEmployeesForLeaveBalances,
} from "@/src/modules/hr/data/get-contract-leave-balances";
import { getNewLeaveRequestData } from "@/src/modules/hr/data/get-new-leave-request-data";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { getLeaveOnBehalfScope } from "@/src/modules/hr/data/leave-on-behalf-scope";
import { leaveFormDates } from "@/src/modules/hr/lib/leave-form-dates";
import { isLeaveOnBehalfTargetAllowed } from "@/src/modules/hr/lib/leave-request-mode";

export const metadata: Metadata = {
  title: "Request leave for employee",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  query?: string;
  employeeId?: string;
  from?: string;
  to?: string;
}>;

export default async function NewOnBehalfLeaveRequestPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const [capabilities, params] = await Promise.all([
    requireAuthenticatedCapabilities(),
    searchParams,
  ]);

  // HR: anyone. A supervisor: the people who report to them directly.
  const scope = await getLeaveOnBehalfScope(capabilities);

  if (scope.kind === "none") {
    // Legacy self-service bookmarks for /people/leave/new (and /leave/new).
    if (capabilities.can("leave.request")) {
      redirect("/me/leave/new");
    }

    notFound();
  }

  const query = params.query?.trim() ?? "";
  const employeeId = params.employeeId?.trim() ?? "";

  if (employeeId) {
    if (!isLeaveOnBehalfTargetAllowed(scope, employeeId)) {
      notFound();
    }

    const user = await requireCurrentUser();
    const data = await getNewLeaveRequestData({
      employeeId,
      actingUserId: user.id,
      organizationId: user.organizationId,
      mode: "onBehalf",
      includeNotOffered: scope.kind === "all",
      includeEventHistory: scope.kind === "all",
    });

    if (!data) {
      notFound();
    }

    // On-behalf must pick another employee — never silently use self.
    if (
      capabilities.employeeId &&
      data.employee.id === capabilities.employeeId
    ) {
      redirect("/me/leave/new");
    }

    return <LeaveRequestForm data={data} dates={leaveFormDates(params)} allowHistoricalRecord={scope.kind === "all"} />;
  }

  // Show people straight away; typing narrows the list.
  const matches = (
    await searchEmployeesForLeaveBalances(query, { listAllWhenEmpty: true })
  ).filter(
    (employee) =>
      employee.id !== capabilities.employeeId &&
      isLeaveOnBehalfTargetAllowed(scope, employee.id),
  );

  return (
    <OnBehalfLeaveEmployeePicker
      query={query}
      matches={matches}
      showNoMatches={Boolean(query) && matches.length === 0}
    />
  );
}
