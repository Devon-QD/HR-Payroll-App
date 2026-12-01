import Link from "next/link";
import { UserRound } from "lucide-react";

import { ListSearchFilters } from "@/src/components/list-search-filters";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  LEAVE_BALANCE_EMPLOYEE_SEARCH_LIMIT,
  type LeaveBalanceEmployeeMatch,
} from "@/src/modules/hr/data/get-contract-leave-balances";

export function OnBehalfLeaveEmployeePicker({
  query,
  matches,
  showNoMatches,
}: {
  query: string;
  matches: LeaveBalanceEmployeeMatch[];
  showNoMatches: boolean;
}) {
  return (
    <PageShell>
      <PeoplePageHeader
        title="Request leave for an employee"
        description="Pick who the leave is for. To request your own leave, use Request my leave."
      />

      <ListSearchFilters
        basePath="/people/leave/new"
        clearHref="/people/leave/new"
        searchPlaceholder="Name, employee number or email"
        searchValue={query}
        values={{ query }}
        fields={[]}
      />

      {!query && matches.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          No employees to choose from yet.
        </p>
      ) : null}

      {showNoMatches ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          No employees matched “{query}”.
        </p>
      ) : null}

      {matches.length > 0 ? (
        <section>
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <UserRound className="size-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold tracking-wide uppercase">
                {query ? "Matching employees" : "Choose an employee"}
              </h2>
            </div>

            <span className="text-xs text-muted-foreground">
              {matches.length} result{matches.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="divide-y divide-border/70">
            {matches.map((employee) => (
              <Link
                key={employee.id}
                href={`/people/leave/new?employeeId=${employee.id}`}
                className="flex flex-col gap-1 px-3 py-4 hover:bg-muted/20 focus-visible:bg-muted/20 focus-visible:outline-none sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-medium">{employee.name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {employee.employeeNumber}
                    {employee.workEmail ? ` · ${employee.workEmail}` : ""}
                  </p>
                </div>

                <p className="text-sm text-muted-foreground">
                  {employee.departmentName ?? "No department"}
                </p>
              </Link>
            ))}
          </div>

          {matches.length >= LEAVE_BALANCE_EMPLOYEE_SEARCH_LIMIT ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Showing the first {LEAVE_BALANCE_EMPLOYEE_SEARCH_LIMIT}
              {query ? ` matches for “${query}”` : " people"}. Search to narrow
              the list.
            </p>
          ) : null}
        </section>
      ) : null}
    </PageShell>
  );
}
