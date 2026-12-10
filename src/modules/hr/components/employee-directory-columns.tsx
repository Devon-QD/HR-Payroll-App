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

export function directoryColumns(
  highlightTokens: readonly string[],
  { sortable = true }: { sortable?: boolean } = {},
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
        <div className="min-w-0">
          <span className="font-medium">
            <HighlightedQueryText
              text={displayNameOf(employee)}
              tokens={highlightTokens}
            />
          </span>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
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
            <p className="text-xs text-muted-foreground">
              {employee.workEmail ? (
                <HighlightedQueryText
                  text={employee.workEmail}
                  tokens={highlightTokens}
                />
              ) : (
                "No work email"
              )}
            </p>
          </div>
        </div>
        </div>
      ),
    },
    {
      id: "number",
      header: "Number",
      sortKey: sortable ? "number" : undefined,
      hideBelow: "sm",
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
      id: "position",
      header: "Position",
      sortKey: sortable ? "position" : undefined,
      hideBelow: "xl",
      cell: (employee) => (
        <HighlightedQueryText
          text={employee.position?.title ?? "Unassigned"}
          tokens={highlightTokens}
        />
      ),
    },
    {
      id: "type",
      header: "Type",
      sortKey: sortable ? "type" : undefined,
      hideBelow: "lg",
      cell: (employee) => label(employee.employmentType),
    },
    {
      id: "status",
      header: "Status",
      sortKey: sortable ? "status" : undefined,
      card: "badges",
      cell: (employee) => (
        <Badge variant={employmentStatusBadgeVariant(employee.employmentStatus)}>
          {label(employee.employmentStatus)}
        </Badge>
      ),
    },
    {
      id: "hireDate",
      header: "Hire date",
      sortKey: sortable ? "hireDate" : undefined,
      defaultOrder: "desc",
      hideBelow: "lg",
      nowrap: true,
      cell: (employee) => formatDisplayDate(employee.hireDate),
    },
  ];
}

