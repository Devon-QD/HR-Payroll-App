import type { ReactNode } from "react";
import { HoverPrefetchLink } from "@/src/components/shell/hover-prefetch-link";

import {
  RecordBand,
  RecordBandChip,
  RecordBandTabs,
  type RecordChipTone,
  type RecordTab,
} from "@/src/components/record/record-band";
import { RecordPhoto, RecordShell } from "@/src/components/record/record-shell";
import {
  QuickFact,
  QuickFactMeter,
  QuickFactPerson,
  QuickFacts,
  QuickFactsGroup,
} from "@/src/components/record/detail";
import { LocalTime } from "@/src/components/record/local-time";
import { formatTenure } from "@/src/lib/tenure";
import { personInitials, personInitialsFromDisplayName } from "@/src/lib/person-initials";
import type { EmployeeRecordSummary } from "@/src/modules/hr/data/get-employee-record-summary";
import { ProfilePhotoEditor } from "@/src/modules/hr/components/profile-photo-editor";
import { enumSentence } from "@/src/modules/hr/lib/employee-overview-facts";
import { APP_TIME_ZONE } from "@/src/lib/today";

export function employmentStatusTone(status: string): RecordChipTone {
  switch (status) {
    case "ACTIVE":
      return "success";
    case "ON_LEAVE":
      return "warning";
    case "TERMINATED":
    case "SUSPENDED":
      return "danger";
    default:
      return "neutral";
  }
}

const dateFormat = new Intl.DateTimeFormat("en-TT", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function supervisorName(summary: EmployeeRecordSummary): string | null {
  const supervisor = summary.supervisor;
  if (!supervisor) return null;
  if (supervisor.employeeName) {
    return `${supervisor.employeeName}${supervisor.isActing ? " (acting)" : ""}`;
  }
  return null;
}

export type EmployeeRecordIdentity = {
  id: string;
  displayName: string;
  firstName: string | null;
  lastName: string | null;
  employeeNumber: string | null;
  workforceCategory: string | null;
  positionTitle: string | null;
  departmentName: string | null;
};

/**
 * Band + quick facts rail for an employee record — shared by the HR employee
 * tabs and My Profile so both read the same. Every fact appears once: the
 * band has name, job · department and status; the rail has employee #, hire
 * date, contact, local time, manager and leave balances.
 */
export function EmployeeRecordFrame({
  identity,
  summary,
  tabs,
  moreTabs,
  tabsLabel,
  actions,
  canChangePhoto,
  extraChips,
  showRail = true,
  canSeeRoutingIssues = false,
  children,
}: {
  identity: EmployeeRecordIdentity;
  summary: EmployeeRecordSummary;
  tabs: RecordTab[];
  moreTabs?: RecordTab[];
  tabsLabel: string;
  actions?: ReactNode;
  canChangePhoto: boolean;
  /** Extra band chips after status / type / category. */
  extraChips?: ReactNode;
  /** Wide form tabs (payroll setup) leave the rail out. */
  showRail?: boolean;
  /** HR (`people.manage`): show "No leave approver set · HR settings". */
  canSeeRoutingIssues?: boolean;
  children?: ReactNode;
}) {
  const isBoard = identity.workforceCategory === "BOARD";
  const manager = supervisorName(summary);
  // Band: name, job · department, status chips only (round 4). Employee #
  // and manager live in the quick facts rail.
  const subtitle = [
    isBoard ? null : identity.positionTitle,
    identity.departmentName,
  ]
    .filter(Boolean)
    .join(" · ");
  const initials =
    identity.firstName || identity.lastName
      ? personInitials(identity.firstName, identity.lastName)
      : personInitialsFromDisplayName(identity.displayName);

  const photo = (
    <RecordPhoto
      src={summary.photoSrc}
      initials={initials}
      alt={`Photo of ${identity.displayName}`}
      name={identity.displayName}
      subtitle={subtitle || null}
      editor={
        canChangePhoto ? (
          <ProfilePhotoEditor
            employeeId={identity.id}
            displayName={identity.displayName}
            hasPhoto={Boolean(summary.photoSrc)}
            maxUploadBytes={summary.photoMaxUploadBytes}
          />
        ) : null
      }
    />
  );

  const band = (
    <RecordBand
      title={identity.displayName}
      subtitle={subtitle || undefined}
      photo={photo}
      chips={
        <>
          <RecordBandChip
            label={enumSentence(summary.employmentStatus)}
            tone={employmentStatusTone(summary.employmentStatus)}
          />
          {isBoard ? (
            <RecordBandChip label="Board member" />
          ) : (
            <RecordBandChip label={enumSentence(summary.employmentType)} />
          )}
          {extraChips}
        </>
      }
      actions={actions}
      tabs={<RecordBandTabs tabs={tabs} more={moreTabs} ariaLabel={tabsLabel} />}
    />
  );

  const vacation = summary.vacation;
  const sick = summary.sick;
  const days = (value: number) =>
    `${value.toLocaleString("en-TT", { maximumFractionDigits: 2 })} day${value === 1 ? "" : "s"} left`;
  const supervisor = summary.supervisor;
  const rail = (
    <QuickFacts>
      <QuickFactsGroup title="Quick facts">
        {identity.employeeNumber ? (
          <QuickFact label="Employee #" value={identity.employeeNumber} />
        ) : null}
        <QuickFact
          label={isBoard ? "Appointed" : "Hired"}
          value={`${dateFormat.format(summary.hireDate)} · ${formatTenure(summary.hireDate)}`}
        />
        {summary.phone ? (
          <QuickFact
            label="Phone"
            value={
              <a href={`tel:${summary.phone.replace(/[^+\d]/g, "")}`}>{summary.phone}</a>
            }
          />
        ) : null}
        {summary.workEmail ? (
          <QuickFact
            label="Email"
            value={<a href={`mailto:${summary.workEmail}`}>{summary.workEmail}</a>}
          />
        ) : null}
        <QuickFact
          label="Local time"
          value={<LocalTime timeZone={APP_TIME_ZONE} suffix={false} />}
        />
      </QuickFactsGroup>

      {!isBoard && supervisor ? (
        <QuickFactsGroup title="Manager">
          {supervisor.employeeName ? (
            <QuickFactPerson
              name={manager ?? supervisor.employeeName}
              subtitle={supervisor.positionTitle}
              initials={personInitialsFromDisplayName(supervisor.employeeName)}
            />
          ) : (
            <p className="nx-qf-note">
              {supervisor.positionTitle
                ? `${supervisor.positionTitle} (vacant)`
                : "Not assigned"}
            </p>
          )}
          {supervisor.employeeName ? (
            <div className="nx-qf-cover" data-testid="manager-cover">
              <p className="nx-qf-cover-label">
                If {(supervisor.employeeName ?? "").split(" ")[0]} is away
              </p>
              {supervisor.coverName ? (
                <QuickFactPerson
                  name={supervisor.coverName}
                  subtitle="Approves leave instead"
                  initials={personInitialsFromDisplayName(supervisor.coverName)}
                />
              ) : (
                <p className="nx-qf-note">The next person up approves</p>
              )}
              {canSeeRoutingIssues && supervisor.employeePositionId ? (
                <HoverPrefetchLink
                  href={`/people/structure?tab=structure&position=${supervisor.employeePositionId}`}
                  className="nx-qf-cover-link"
                >
                  Change approval path
                </HoverPrefetchLink>
              ) : null}
            </div>
          ) : null}
          {/* The resolver's routing message is internal: HR gets one short
              line with a link, employees see nothing. */}
          {!supervisor.employeeName && supervisor.issueMessage && canSeeRoutingIssues ? (
            <p className="nx-qf-note">
              No leave approver set ·{" "}
              <HoverPrefetchLink
                href={supervisor.employeePositionId ? `/people/structure?tab=structure&position=${supervisor.employeePositionId}` : "/people/structure?tab=attention"}
                className="font-medium text-primary underline-offset-2 hover:underline"
              >
                Fix in Organization
              </HoverPrefetchLink>
            </p>
          ) : null}
        </QuickFactsGroup>
      ) : null}

      {vacation || sick ? (
        <QuickFactsGroup title="Leave">
          {vacation ? (
            <>
              <QuickFact label={vacation.label ?? "Vacation"} value={days(vacation.available)} />
              {vacation.entitlement > 0 ? (
                <QuickFactMeter
                  percent={(vacation.available / vacation.entitlement) * 100}
                  label={`${vacation.available} of ${vacation.entitlement} ${vacation.label ?? "vacation"} days left`}
                />
              ) : null}
            </>
          ) : null}
          {sick ? <QuickFact label={sick.label ?? "Sick"} value={days(sick.available)} /> : null}
        </QuickFactsGroup>
      ) : null}
    </QuickFacts>
  );

  return (
    <RecordShell
      band={band}
      rail={showRail ? rail : undefined}
      hasPhoto
      // Board members are payroll-only: their record wears the Payroll colour.
      area={isBoard ? "payroll" : undefined}
    >
      {children}
    </RecordShell>
  );
}
