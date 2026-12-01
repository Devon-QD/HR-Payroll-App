import type { ReactNode } from "react";
import {
  BriefcaseBusiness,
  CalendarDays,
  Clock,
  Hash,
  Mail,
  Network,
  Phone,
} from "lucide-react";

import {
  RecordBand,
  RecordBandChip,
  RecordBandTabs,
  type RecordChipTone,
  type RecordTab,
} from "@/src/components/record/record-band";
import {
  RailGroup,
  RailLine,
  RailMeter,
  RailStat,
  RecordPhoto,
  RecordShell,
  RecordSummaryRail,
} from "@/src/components/record/record-shell";
import { LocalTime } from "@/src/components/record/local-time";
import { formatTenure } from "@/src/lib/tenure";
import { personInitials, personInitialsFromDisplayName } from "@/src/lib/person-initials";
import type { EmployeeRecordSummary } from "@/src/modules/hr/data/get-employee-record-summary";
import { ProfilePhotoEditor } from "@/src/modules/hr/components/profile-photo-editor";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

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

const APP_TIME_ZONE =
  process.env.NEXT_PUBLIC_APP_TIME_ZONE || "America/Port_of_Spain";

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
 * Band + summary rail for an employee record — shared by the HR employee
 * tabs and My Profile so both read the same.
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
  children?: ReactNode;
}) {
  const isBoard = identity.workforceCategory === "BOARD";
  const manager = supervisorName(summary);
  const subtitle = [
    isBoard ? "Board member" : identity.positionTitle,
    identity.departmentName,
    manager ? `reports to ${manager}` : null,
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
      editor={
        canChangePhoto ? (
          <ProfilePhotoEditor
            employeeId={identity.id}
            displayName={identity.displayName}
            hasPhoto={Boolean(summary.photoSrc)}
          />
        ) : null
      }
    />
  );

  const band = (
    <RecordBand
      title={identity.displayName}
      eyebrow={identity.employeeNumber ?? undefined}
      subtitle={subtitle || undefined}
      photo={photo}
      chips={
        <>
          <RecordBandChip
            label={label(summary.employmentStatus)}
            tone={employmentStatusTone(summary.employmentStatus)}
          />
          {isBoard ? (
            <RecordBandChip label="Board member" />
          ) : (
            <RecordBandChip label={label(summary.employmentType)} />
          )}
          {extraChips}
        </>
      }
      actions={actions}
      tabs={<RecordBandTabs tabs={tabs} more={moreTabs} ariaLabel={tabsLabel} />}
    />
  );

  const vacation = summary.vacation;
  const rail = (
    <RecordSummaryRail>
      <RailGroup title="Contact">
        {summary.phone ? (
          <RailLine icon={Phone}>
            <a href={`tel:${summary.phone.replace(/[^+\d]/g, "")}`}>{summary.phone}</a>
          </RailLine>
        ) : null}
        {summary.workEmail ? (
          <RailLine icon={Mail}>
            <a href={`mailto:${summary.workEmail}`}>{summary.workEmail}</a>
          </RailLine>
        ) : null}
        <RailLine icon={Clock}>
          <LocalTime timeZone={APP_TIME_ZONE} />
        </RailLine>
      </RailGroup>

      <RailGroup title={isBoard ? "Appointment" : "Job"}>
        <RailLine
          icon={BriefcaseBusiness}
          note={isBoard ? undefined : label(summary.employmentType)}
        >
          {isBoard ? "Board member" : (identity.positionTitle ?? "No position")}
        </RailLine>
        {identity.departmentName ? (
          <RailLine icon={Network}>{identity.departmentName}</RailLine>
        ) : null}
        {identity.employeeNumber ? (
          <RailLine icon={Hash}>{identity.employeeNumber}</RailLine>
        ) : null}
      </RailGroup>

      <RailGroup title={isBoard ? "Appointed" : "Hire date"}>
        <RailLine icon={CalendarDays} note={formatTenure(summary.hireDate)}>
          {dateFormat.format(summary.hireDate)}
        </RailLine>
      </RailGroup>

      {!isBoard && summary.supervisor ? (
        <RailGroup title="Manager">
          {summary.supervisor.employeeName ? (
            <div className="nx-rail-person">
              <span className="nx-rail-person-avatar" aria-hidden>
                {personInitialsFromDisplayName(summary.supervisor.employeeName)}
              </span>
              <div className="min-w-0">
                <b className="block truncate text-[0.8125rem] font-semibold text-heading">
                  {manager}
                </b>
                {summary.supervisor.positionTitle ? (
                  <small className="block truncate text-xs text-muted-foreground">
                    {summary.supervisor.positionTitle}
                  </small>
                ) : null}
              </div>
            </div>
          ) : (
            <p className="text-muted-foreground">
              {summary.supervisor.positionTitle
                ? `${summary.supervisor.positionTitle} (vacant)`
                : "Not assigned"}
            </p>
          )}
        </RailGroup>
      ) : null}

      {vacation ? (
        <RailGroup title="Leave">
          <RailStat
            label="Vacation"
            value={`${vacation.available.toLocaleString("en-TT", { maximumFractionDigits: 2 })} days`}
          />
          {vacation.entitlement > 0 ? (
            <RailMeter
              percent={(vacation.available / vacation.entitlement) * 100}
              label={`${vacation.available} of ${vacation.entitlement} vacation days left`}
            />
          ) : null}
        </RailGroup>
      ) : null}
    </RecordSummaryRail>
  );

  return (
    <RecordShell band={band} rail={showRail ? rail : undefined} hasPhoto>
      {children}
    </RecordShell>
  );
}
