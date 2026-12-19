import Link from "next/link";
import { CalendarPlus, ChevronLeft, ChevronRight, Mail } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PhotoOrInitials } from "@/src/components/app/photo-or-initials";
import { PanelCallout, PanelSection } from "@/src/components/record/panel-parts";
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
 * A person at a glance from the People list (`?person=`), in the shared panel
 * layout: their job as the headline, anything about the contract or still open
 * as notices, then contact and employment, with previous / next, Email, Leave
 * and Open full profile at the bottom.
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
      description={board ? "Board" : (employee.department?.name ?? "No department")}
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
          {employee.workEmail ? (
            <Button variant="outline" size="icon" aria-label={`Email ${name}`} title="Email" nativeButton={false} render={<a href={`mailto:${employee.workEmail}`} />}>
              <Mail />
            </Button>
          ) : null}
          {canManage && !board ? (
            <Button variant="outline" nativeButton={false} render={<Link href={`/people/leave/new?employeeId=${employee.id}`} />}>
              <CalendarPlus />
              Leave
            </Button>
          ) : null}
          <Button nativeButton={false} render={<Link href={recordHref} />}>
            Open full profile
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <p className="text-xl leading-tight font-semibold text-heading">{employee.position?.title ?? "No position"}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={employmentStatusBadgeVariant(employee.employmentStatus)}>{label(employee.employmentStatus)}</Badge>
            {board ? <Badge variant="outline">Board member</Badge> : null}
            {!board ? <span className="font-mono text-xs text-muted-foreground">{employee.employeeNumber}</span> : null}
          </div>
        </div>

        {end.kind === "ended" ? (
          <PanelCallout tone="danger" title="Contract ended">
            {formatDisplayDate(end.date)}
          </PanelCallout>
        ) : end.kind === "soon" ? (
          <PanelCallout title="Contract ending soon">
            {formatDisplayDate(end.date)} · {inDays(end.days)}
          </PanelCallout>
        ) : null}

        {quickView.openFacts ? (
          <section className="space-y-2" data-testid="quick-view-still-open">
            <h3 className="text-xs font-medium text-muted-foreground">Still open</h3>
            {quickView.openFacts.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing is open for them.</p>
            ) : (
              quickView.openFacts.map((fact) => (
                <PanelCallout key={fact.key} title={fact.label} href={fact.href ?? undefined}>
                  {fact.reason ?? null}
                </PanelCallout>
              ))
            )}
          </section>
        ) : null}

        <PanelSection title="Contact" testId="quick-view-contact">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <Fact name="Phone">
              {employee.phone ? (
                <a href={`tel:${employee.phone.replace(/[^+\d]/g, "")}`} className="underline-offset-2 hover:underline" data-testid="quick-view-phone">
                  {employee.phone}
                </a>
              ) : (
                "None"
              )}
            </Fact>
            <Fact name="Work email">
              {employee.workEmail ? (
                <a href={`mailto:${employee.workEmail}`} className="underline-offset-2 hover:underline">
                  {employee.workEmail}
                </a>
              ) : (
                "None"
              )}
            </Fact>
          </dl>
        </PanelSection>

        <PanelSection title="Employment" href={recordHref}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <Fact name="Employment type">{label(employee.employmentType)}</Fact>
            <Fact name="Hire date">{formatDisplayDate(employee.hireDate)}</Fact>
            <Fact name="Contract ends">
              {end.kind === "none" ? "No end date" : `${formatDisplayDate(end.date)}${end.kind === "soon" ? ` (${inDays(end.days)})` : end.kind === "ended" ? " (ended)" : ""}`}
            </Fact>
          </dl>
        </PanelSection>
      </div>
    </PersonQuickViewShell>
  );
}
