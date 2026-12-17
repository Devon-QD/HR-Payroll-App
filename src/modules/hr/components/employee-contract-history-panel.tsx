import { Badge } from "@/components/ui/badge";
import {
  DirectoryDesktopOnly,
  DirectoryListCard,
  DirectoryMobileList,
  HubEmptyState,
} from "@/src/components/layout/hub-ui";
import {
  activeStateBadgeVariant,
  employmentContractStatusBadgeVariant,
} from "@/src/config/ui-colors";
import { MoneyAmount } from "@/src/components/money-amount";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import type { EmploymentContractListRecord } from "@/src/modules/hr/data/get-employment-contracts";
import { EmployeeDirectoryRow } from "@/src/modules/hr/components/employee-directory-row";
import { resolveProbationStatus } from "@/src/modules/hr/lib/contract-probation";
import { isLiveCurrentEmploymentContract, isScheduledEmploymentContract } from "@/src/modules/hr/lib/should-auto-expire-employment-contract";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function money(value: string, currency: string): string {
  return formatMoney(value, { currency });
}

function ContractStatusBadges({
  contract,
  probationWarningDays,
}: {
  contract: EmploymentContractListRecord;
  probationWarningDays?: number;
}) {
  const isLiveCurrent = isLiveCurrentEmploymentContract({
    status: contract.status,
    isCurrent: contract.isCurrent,
  });
  const isScheduled = isScheduledEmploymentContract({
    status: contract.status,
    isCurrent: contract.isCurrent,
    startDate: contract.startDate,
  });
  const probation = resolveProbationStatus(contract.probationEndDate, undefined, contract.probationConfirmedOn !== null, probationWarningDays);

  return (
    <div className="flex flex-wrap gap-1.5">
      <Badge
        variant={
          isLiveCurrent
            ? activeStateBadgeVariant(true)
            : employmentContractStatusBadgeVariant(
                isScheduled ? "APPROVED" : contract.status,
              )
        }
      >
        {isLiveCurrent
          ? "Current"
          : isScheduled
            ? "Scheduled"
            : label(contract.status)}
      </Badge>
      {probation.phase === "active" || probation.phase === "upcoming" || probation.phase === "confirmed" ? (
        <Badge variant="outline">{probation.label}</Badge>
      ) : null}
      {probation.phase === "ended" && isLiveCurrent ? (
        <Badge variant="outline">Probation ended</Badge>
      ) : null}
    </div>
  );
}

function allowanceAmount(
  contract: EmploymentContractListRecord,
  categoryName: string,
): string | null {
  const matches = contract.allowanceItems.filter(
    (allowance) => allowance.categoryName === categoryName,
  );

  if (matches.length === 0) {
    return null;
  }

  return matches
    .map((allowance) => {
      const amount = money(allowance.amount, contract.currency);
      return allowance.frequency !== "MONTHLY"
        ? `${amount} · ${label(allowance.frequency)}`
        : amount;
    })
    .join(", ");
}

export function EmployeeContractHistoryPanel({
  employeeId,
  contracts,
  emptyMessage = "No employment contracts yet. Create a contract to start this person’s history.",
  showPay = true,
  probationWarningDays,
}: {
  employeeId: string;
  contracts: EmploymentContractListRecord[];
  /** False when the viewer may not see remuneration: pay columns are left out. */
  showPay?: boolean;
  emptyMessage?: string;
  /** The organisation's probation warning window (Settings → Employment setup). */
  probationWarningDays?: number;
}) {
  if (contracts.length === 0) {
    return <HubEmptyState message={emptyMessage} />;
  }

  const allowanceHeadings = Array.from(
    new Set(
      contracts.flatMap((contract) =>
        contract.allowanceItems.map((allowance) => allowance.categoryName),
      ),
    ),
  ).sort((left, right) => left.localeCompare(right));

  return (
    <section>
      <DirectoryMobileList>
        {contracts.map((contract) => {
          const href = `/people/employees/${employeeId}/contracts/${contract.id}`;

          return (
            <DirectoryListCard
              key={contract.id}
              href={href}
              title={contract.jobTitle}
              subtitle={[
                formatDisplayDate(contract.startDate),
                contract.endDate
                  ? formatDisplayDate(contract.endDate)
                  : "No end date",
              ].join(" · ")}
              meta={
                showPay
                  ? [
                      contract.baseSalary === "" ? "Salary not known yet" : `${money(contract.baseSalary, contract.currency)} base`,
                      ...contract.allowanceItems.map(
                        (allowance) =>
                          `${allowance.categoryName} ${money(allowance.amount, contract.currency)}`,
                      ),
                    ].join(" · ")
                  : undefined
              }
              badges={<ContractStatusBadges contract={contract} probationWarningDays={probationWarningDays} />}
            />
          );
        })}
      </DirectoryMobileList>

      <DirectoryDesktopOnly>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-border text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-3 font-medium">Position</th>
                <th className="px-3 py-3 font-medium">Start date</th>
                <th className="px-3 py-3 font-medium">End date</th>
                <th className="px-3 py-3 font-medium">Probation</th>
                {showPay ? <th className="px-3 py-3 font-medium">Base salary</th> : null}
                {!showPay ? null : allowanceHeadings.length === 0 ? (
                  <th className="px-3 py-3 font-medium">Allowances</th>
                ) : (
                  allowanceHeadings.map((heading) => (
                    <th key={heading} className="px-3 py-3 font-medium">
                      {heading}
                    </th>
                  ))
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {contracts.map((contract) => {
                const href = `/people/employees/${employeeId}/contracts/${contract.id}`;

                return (
                  <EmployeeDirectoryRow
                    key={contract.id}
                    href={href}
                    label={`View ${contract.jobTitle}`}
                  >
                    <td className="px-3 py-4">
                      <span className="font-medium group-hover:underline">
                        {contract.jobTitle}
                      </span>
                      <div className="mt-1">
                        <ContractStatusBadges contract={contract} probationWarningDays={probationWarningDays} />
                      </div>
                    </td>
                    <td className="px-3 py-4">
                      {formatDisplayDate(contract.startDate)}
                    </td>
                    <td className="px-3 py-4">
                      {contract.endDate
                        ? formatDisplayDate(contract.endDate)
                        : "No end date"}
                    </td>
                    <td className="px-3 py-4">
                      {contract.probationEndDate
                        ? formatDisplayDate(contract.probationEndDate)
                        : "—"}
                    </td>
                    {showPay ? (
                      <td className="px-3 py-4">
                        <MoneyAmount
                          value={contract.baseSalary}
                          fallback="Not known yet"
                          currency={contract.currency}
                          size="sm"
                        />
                      </td>
                    ) : null}
                    {!showPay ? null : allowanceHeadings.length === 0 ? (
                      <td className="px-3 py-4 text-muted-foreground">None</td>
                    ) : (
                      allowanceHeadings.map((heading) => {
                        const amount = allowanceAmount(contract, heading);
                        if (!amount) {
                          return (
                            <td key={heading} className="px-3 py-4">
                              <span className="text-muted-foreground">—</span>
                            </td>
                          );
                        }
                        const matches = contract.allowanceItems.filter(
                          (allowance) => allowance.categoryName === heading,
                        );
                        if (matches.length === 1) {
                          const allowance = matches[0]!;
                          return (
                            <td key={heading} className="px-3 py-4">
                              <span className="inline-flex flex-wrap items-baseline gap-1">
                                <MoneyAmount
                                  value={allowance.amount}
                                  currency={contract.currency}
                                  size="sm"
                                />
                                {allowance.frequency !== "MONTHLY" ? (
                                  <span className="text-xs text-muted-foreground">
                                    · {label(allowance.frequency)}
                                  </span>
                                ) : null}
                              </span>
                            </td>
                          );
                        }
                        return (
                          <td key={heading} className="px-3 py-4">
                            {amount}
                          </td>
                        );
                      })
                    )}
                  </EmployeeDirectoryRow>
                );
              })}
            </tbody>
          </table>
        </div>
      </DirectoryDesktopOnly>
    </section>
  );
}
