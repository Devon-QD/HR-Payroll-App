import Link from "next/link";
import { CalendarPlus, ChevronLeft, ChevronRight, Mail, UserRound } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PhotoOrInitials } from "@/src/components/app/photo-or-initials";
import { employmentStatusBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDate } from "@/src/lib/format";
import { buildListFilterUrl } from "@/src/lib/list-filter-url";
import { personInitials } from "@/src/lib/person-initials";
import type { EmployeeDirectoryItem } from "@/src/modules/hr/data/get-employees";
import type { QuickView } from "@/src/modules/hr/data/get-people-directory-page";
import { contractEnd, inDays } from "@/src/modules/hr/lib/directory-dates";
import { profilePhotoSizedSrc } from "@/src/modules/hr/lib/profile-photo-shared";
import { boardMemberRecordHref, isBoardMember } from "@/src/modules/hr/lib/staff-only";

import { displayNameOf } from "./employee-directory-columns";
import { PersonQuickViewShell } from "./person-quick-view-shell";

function label(value: string): string {
  if (value === "TERMINATED") return "Left";
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^\w/, (character) => character.toUpperCase());
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="min-w-0 text-right wrap-break-word">{children}</dd>
    </div>
  );
}

/**
 * A person at a glance from the People list (`?person=`): who they are, their
 * job and contract, and (for HR) what is still open, with previous / next to
 * go through the list without leaving it.
 */
export function PersonQuickView({
  employee,
  quickView,
  values,
  canManage,
  today,
}: {
  employee: EmployeeDirectoryItem;
  quickView: QuickView;
  values: Record<string, string | undefined>;
  canManage: boolean;
  today: string;
}) {
  const hrefFor = (person: string | undefined) => buildListFilterUrl("/people", { ...values, person });
  const name = displayNameOf(employee);
  const board = isBoardMember(employee.workforceCategory);
  const recordHref = board ? boardMemberRecordHref(employee.id) : `/people/employees/${employee.id}`;
  const end = contractEnd(employee.contractEndDate, today);

  return (
    <PersonQuickViewShell
      closeHref={hrefFor(undefined)}
      title={name}
      description={employee.position?.title ?? "No position"}
      leading={
        <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-full bg-tint text-sm font-bold text-primary" aria-hidden>
          <PhotoOrInitials
            src={employee.photoSrc ? profilePhotoSizedSrc(employee.photoSrc, 128) : null}
            initials={personInitials(employee.preferredName ?? employee.firstName, employee.lastName)}
          />
        </span>
      }
      footer={
        <>
          <div className="mr-auto flex gap-2">
            <Button
              variant="outline"
              size="icon"
              nativeButton={false}
              disabled={!quickView.previousId}
              aria-label="Previous person"
              data-testid="quick-view-previous"
              render={quickView.previousId ? <Link href={hrefFor(quickView.previousId)} scroll={false} prefetch={false} /> : <span />}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              size="icon"
              nativeButton={false}
              disabled={!quickView.nextId}
              aria-label="Next person"
              data-testid="quick-view-next"
              render={quickView.nextId ? <Link href={hrefFor(quickView.nextId)} scroll={false} prefetch={false} /> : <span />}
            >
              <ChevronRight />
            </Button>
          </div>
          <Button nativeButton={false} render={<Link href={recordHref} />}>
            Open full profile
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={employmentStatusBadgeVariant(employee.employmentStatus)}>
            {label(employee.employmentStatus)}
          </Badge>
          {board ? <Badge variant="outline">Board member</Badge> : null}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {employee.workEmail ? (
            <Button variant="outline" nativeButton={false} render={<a href={`mailto:${employee.workEmail}`} />}>
              <Mail />
              Email
            </Button>
          ) : (
            <Button variant="outline" disabled>
              <Mail />
              No email
            </Button>
          )}
          {canManage && !board ? (
            <Button
              variant="outline"
              nativeButton={false}
              render={<Link href={`/people/leave/new?employeeId=${employee.id}`} />}
            >
              <CalendarPlus />
              Leave
            </Button>
          ) : null}
          <Button variant="outline" nativeButton={false} render={<Link href={recordHref} />}>
            <UserRound />
            Profile
          </Button>
        </div>

        <section className="space-y-2" data-testid="quick-view-contact">
          <h3 className="text-sm font-semibold">Contact</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <Fact name="Phone">
              {employee.phone ? (
                <a
                  href={`tel:${employee.phone.replace(/[^+\d]/g, "")}`}
                  className="underline-offset-2 hover:underline"
                  data-testid="quick-view-phone"
                >
                  {employee.phone}
                </a>
              ) : (
                "None"
              )}
            </Fact>
            <Fact name="Work email">
              {employee.workEmail ? (
                <a
                  href={`mailto:${employee.workEmail}`}
                  className="underline-offset-2 hover:underline"
                >
                  {employee.workEmail}
                </a>
              ) : (
                "None"
              )}
            </Fact>
          </dl>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Employment</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            {!board ? <Fact name="Number">{employee.employeeNumber}</Fact> : null}
            <Fact name="Department">{employee.department?.name ?? "Unassigned"}</Fact>
            <Fact name="Position">{employee.position?.title ?? "Unassigned"}</Fact>
            <Fact name="Employment type">{label(employee.employmentType)}</Fact>
            <Fact name="Hire date">{formatDisplayDate(employee.hireDate)}</Fact>
            <Fact name="Contract ends">
              {end.kind === "none"
                ? "No end date"
                : `${formatDisplayDate(end.date)}${end.kind === "soon" ? ` (${inDays(end.days)})` : end.kind === "ended" ? " (ended)" : ""}`}
            </Fact>
          </dl>
        </section>

        {quickView.openFacts ? (
          <section className="space-y-2" data-testid="quick-view-still-open">
            <h3 className="text-sm font-semibold">Still open</h3>
            {quickView.openFacts.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing is open for them.</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {quickView.openFacts.map((fact) => (
                  <li key={fact.key}>
                    {fact.href ? (
                      <Link href={fact.href} className="flex items-center gap-3 px-3 py-2 hover:bg-muted/40">
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm">{fact.label}</span>
                          {fact.reason ? <span className="block text-xs text-muted-foreground">{fact.reason}</span> : null}
                        </span>
                        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                      </Link>
                    ) : (
                      <div className="px-3 py-2">
                        <span className="block text-sm">{fact.label}</span>
                        {fact.reason ? <span className="block text-xs text-muted-foreground">{fact.reason}</span> : null}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
      </div>
    </PersonQuickViewShell>
  );
}
