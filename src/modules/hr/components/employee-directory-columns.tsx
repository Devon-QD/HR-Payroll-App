import { Mail } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { PhotoOrInitials } from "@/src/components/app/photo-or-initials";
import { PhotoViewerTrigger } from "@/src/components/app/photo-viewer";
import { profilePhotoSizedSrc } from "@/src/modules/hr/lib/profile-photo-shared";
import type { DataTableColumn } from "@/src/components/app/collection";
import { employmentStatusBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDate } from "@/src/lib/format";
import { personInitials } from "@/src/lib/person-initials";
import type { EmployeeDirectoryItem } from "@/src/modules/hr/data/get-employees";
import { NO_SIGN_IN_NOTE } from "@/src/modules/hr/lib/employee-sign-in";
import {
  contractEnd,
  inDays,
  isNewHire,
} from "@/src/modules/hr/lib/directory-dates";

import {
  HighlightedCategoryBadge,
  HighlightedQueryText,
} from "./highlighted-query-text";

/** Shared People directory columns (browse table and live search). */

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

type DirectoryEmployee = EmployeeDirectoryItem;

export function displayNameOf(employee: DirectoryEmployee): string {
  return [employee.preferredName ?? employee.firstName, employee.lastName].join(
    " ",
  );
}

function statusLabel(status: string): string {
  return status === "TERMINATED" ? "Left" : label(status);
}

/** "Clerical Assistant · name@work" under the name; either may be missing. */
function PositionAndEmail({
  employee,
  tokens,
}: {
  employee: DirectoryEmployee;
  tokens: readonly string[];
}) {
  const title = employee.position?.title?.trim();
  return (
    <p className="mt-0.5 text-xs font-normal text-muted-foreground">
      {title ? <HighlightedQueryText text={title} tokens={tokens} /> : "No position"}
      {/* Phone cards have an Email button instead of the address. */}
      <span className={employee.workEmail ? "hidden md:inline" : undefined}>
        <span aria-hidden> · </span>
        {employee.workEmail ? (
          <HighlightedQueryText text={employee.workEmail} tokens={tokens} />
        ) : (
          "No work email"
        )}
      </span>
    </p>
  );
}

function ContractEndCell({
  endDate,
  today,
  prefix,
}: {
  endDate: string | null | undefined;
  today: string;
  prefix?: string;
}) {
  const end = contractEnd(endDate, today);
  if (end.kind === "none") {
    return prefix ? null : <span className="text-muted-foreground">—</span>;
  }
  return (
    <span data-testid="directory-contract-end" data-kind={end.kind}>
      {prefix ? `${prefix} ` : null}
      {formatDisplayDate(end.date)}
      {end.kind === "soon" ? (
        <span className="block text-xs font-medium text-warning-ink">
          {inDays(end.days)}
        </span>
      ) : end.kind === "ended" ? (
        <span className="block text-xs text-muted-foreground">ended</span>
      ) : null}
    </span>
  );
}

export function directoryColumns(
  highlightTokens: readonly string[],
  {
    sortable = true,
    today,
  }: { sortable?: boolean; today: string },
): DataTableColumn<DirectoryEmployee>[] {
  return [
    {
      id: "name",
      header: "Name",
      sortKey: sortable ? "name" : undefined,
      cell: (employee) => (
        <div className="flex min-w-0 items-start gap-3">
          <PhotoViewerTrigger
            src={employee.photoSrc}
            name={displayNameOf(employee)}
            subtitle={employee.position?.title ?? null}
            className="relative z-[2] h-auto w-auto shrink-0 rounded-full"
          >
            <span
              className="mt-0.5 grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-tint text-xs font-bold text-primary"
              aria-hidden
            >
              <PhotoOrInitials
                src={employee.photoSrc ? profilePhotoSizedSrc(employee.photoSrc, 128) : null}
                initials={personInitials(employee.preferredName ?? employee.firstName, employee.lastName)}
              />
            </span>
          </PhotoViewerTrigger>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium">
                <HighlightedQueryText
                  text={displayNameOf(employee)}
                  tokens={highlightTokens}
                />
              </span>
              {employee.employmentStatus !== "ACTIVE" ? (
                <Badge
                  variant={employmentStatusBadgeVariant(employee.employmentStatus)}
                  data-testid="directory-status"
                >
                  {statusLabel(employee.employmentStatus)}
                </Badge>
              ) : null}
              {isNewHire(employee.hireDate, today) ? (
                <Badge
                  variant="outline"
                  title={`Started ${formatDisplayDate(employee.hireDate)}`}
                  data-testid="directory-new-hire"
                >
                  New
                </Badge>
              ) : null}
              <HighlightedCategoryBadge
                category={employee.workforceCategory}
                tokens={highlightTokens}
              />
              {employee.noSignIn ? (
                <Badge
                  variant="outline"
                  title={NO_SIGN_IN_NOTE}
                  data-testid="directory-no-sign-in"
                >
                  No sign-in
                </Badge>
              ) : null}
            </div>
            <PositionAndEmail employee={employee} tokens={highlightTokens} />
            {/* Phone cards: the contract end and a one-tap email. */}
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-normal md:hidden">
              <ContractEndCell
                endDate={employee.contractEndDate}
                today={today}
                prefix="Contract ends"
              />
              {employee.workEmail ? (
                <a
                  href={`mailto:${employee.workEmail}`}
                  className="relative z-[2] inline-flex min-h-8 items-center gap-1 rounded-md border border-border px-2 font-medium text-foreground"
                  aria-label={`Email ${displayNameOf(employee)}`}
                >
                  <Mail className="size-3.5" aria-hidden />
                  Email
                </a>
              ) : null}
            </div>
          </div>
        </div>
      ),
    },
    {
      id: "number",
      header: "Number",
      sortKey: sortable ? "number" : undefined,
      hideBelow: "lg",
      mono: true,
      card: "subtitle",
      cell: (employee) =>
        employee.workforceCategory === "BOARD" ? (
          "—"
        ) : (
          <HighlightedQueryText
            text={employee.employeeNumber}
            tokens={highlightTokens}
          />
        ),
    },
    {
      id: "department",
      header: "Department",
      sortKey: sortable ? "department" : undefined,
      card: "subtitle",
      cell: (employee) => (
        <HighlightedQueryText
          text={employee.department?.name ?? "Unassigned"}
          tokens={highlightTokens}
        />
      ),
    },
    {
      id: "contractEnd",
      header: "Contract ends",
      card: "hidden",
      nowrap: true,
      cell: (employee) => (
        <ContractEndCell endDate={employee.contractEndDate} today={today} />
      ),
    },
    {
      id: "hireDate",
      header: "Hire date",
      sortKey: sortable ? "hireDate" : undefined,
      defaultOrder: "desc",
      hideBelow: "xl",
      card: "hidden",
      nowrap: true,
      cell: (employee) => formatDisplayDate(employee.hireDate),
    },
  ];
}
