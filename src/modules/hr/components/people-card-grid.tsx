import Link from "next/link";
import { Eye, Mail } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { PhotoOrInitials } from "@/src/components/app/photo-or-initials";
import { employmentStatusBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDate } from "@/src/lib/format";
import { personInitials } from "@/src/lib/person-initials";
import type { EmployeeDirectoryItem } from "@/src/modules/hr/data/get-employees";
import { contractEnd, inDays, isNewHire } from "@/src/modules/hr/lib/directory-dates";
import { profilePhotoSizedSrc } from "@/src/modules/hr/lib/profile-photo-shared";

import { displayNameOf } from "./employee-directory-columns";

function statusLabel(status: string): string {
  if (status === "TERMINATED") return "Left";
  return status.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

/**
 * People as photo cards: who is who at a glance. Each card opens the record;
 * the eye opens the quick view.
 */
export function PeopleCardGrid({
  employees,
  recordHref,
  quickViewHref,
  today,
  empty,
}: {
  employees: EmployeeDirectoryItem[];
  recordHref: (employee: EmployeeDirectoryItem) => string;
  quickViewHref: (employee: EmployeeDirectoryItem) => string;
  today: string;
  empty: React.ReactNode;
}) {
  if (employees.length === 0) return <>{empty}</>;
  return (
    <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" data-testid="people-card-grid">
      {employees.map((employee) => {
        const name = displayNameOf(employee);
        const end = contractEnd(employee.contractEndDate, today);
        return (
          <li
            key={employee.id}
            className="relative flex flex-col items-center gap-2 rounded-xl border border-border bg-card p-4 text-center shadow-card transition-shadow hover:shadow-lift"
            data-testid="people-card"
          >
            <Link href={recordHref(employee)} className="absolute inset-0 z-[1] rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-label={`View ${name}`} />
            <span className="grid size-20 place-items-center overflow-hidden rounded-full bg-tint text-lg font-bold text-primary" aria-hidden>
              <PhotoOrInitials
                src={employee.photoSrc ? profilePhotoSizedSrc(employee.photoSrc, 256) : null}
                initials={personInitials(employee.preferredName ?? employee.firstName, employee.lastName)}
              />
            </span>
            <div className="min-w-0">
              <p className="font-medium">{name}</p>
              <p className="text-xs text-muted-foreground">{employee.position?.title ?? "No position"}</p>
              <p className="text-xs text-muted-foreground">{employee.department?.name ?? "Unassigned"}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5">
              {employee.employmentStatus !== "ACTIVE" ? (
                <Badge variant={employmentStatusBadgeVariant(employee.employmentStatus)}>{statusLabel(employee.employmentStatus)}</Badge>
              ) : null}
              {isNewHire(employee.hireDate, today) ? <Badge variant="outline">New</Badge> : null}
              {end.kind === "soon" ? (
                <Badge variant="outline" title={`Contract ends ${formatDisplayDate(end.date)}`}>
                  Contract ends {inDays(end.days)}
                </Badge>
              ) : null}
            </div>
            <div className="mt-auto flex gap-2 pt-1">
              {employee.workEmail ? (
                <a
                  href={`mailto:${employee.workEmail}`}
                  className="relative z-[2] inline-flex min-h-8 items-center gap-1 rounded-md border border-border px-2 text-xs font-medium"
                  aria-label={`Email ${name}`}
                >
                  <Mail className="size-3.5" aria-hidden />
                  Email
                </a>
              ) : null}
              <Link
                href={quickViewHref(employee)}
                scroll={false}
                prefetch={false}
                className="relative z-[2] hidden min-h-8 items-center gap-1 rounded-md border border-border px-2 text-xs font-medium md:inline-flex"
                aria-label={`Quick view of ${name}`}
              >
                <Eye className="size-3.5" aria-hidden />
                Quick view
              </Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
