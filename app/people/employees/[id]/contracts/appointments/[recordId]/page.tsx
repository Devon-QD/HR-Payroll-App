import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Pencil, Route, UserCog } from "lucide-react";

import { Button } from "@/components/ui/button";
import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard, QuickFactPerson, SpanBar } from "@/src/components/record/detail";
import { RecordBand, RecordBandChip } from "@/src/components/record/record-band";
import { RecordShell } from "@/src/components/record/record-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { personInitials } from "@/src/lib/person-initials";
import { todayIsoDate } from "@/src/lib/today";
import { ConcurrentAppointmentClose } from "@/src/modules/employment-config/components/concurrent-appointment-close";
import { ConcurrentAppointmentRemove } from "@/src/modules/employment-config/components/concurrent-appointment-remove";
import { concurrentAppointmentRemovalBlockers } from "@/src/modules/employment-config/data/appointment-removal";
import {
  EmploymentMilestoneList,
  EmploymentOverviewSections,
  EmploymentQuickFacts,
} from "@/src/modules/employment-config/components/employment-overview";
import {
  getConcurrentAppointment,
  getConcurrentDisplay,
} from "@/src/modules/employment-config/data/get-concurrent-appointments";
import { getScopedEmployee } from "@/src/modules/employment-config/data/get-scoped-employee";
import { viewerAccessFor } from "@/src/modules/employment-config/data/load-employment-config";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getActingSeat } from "@/src/modules/hr/data/get-job-changes";
import { canViewProfilePhoto, getProfilePhotoSrc } from "@/src/modules/hr/data/profile-photo";
import { resolveEmployeeContractAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "Acting Appointment",
};

export const dynamic = "force-dynamic";

export default async function ConcurrentAppointmentPage({
  params,
}: {
  params: Promise<{ id: string; recordId: string }>;
}) {
  const { id, recordId } = await params;
  const access = await resolveEmployeeContractAccess(id);
  const employee = await getScopedEmployee(id);
  if (!employee) notFound();
  const appointment = await getConcurrentAppointment(id, recordId);
  if (!appointment) notFound();
  const display = await getConcurrentDisplay(appointment, viewerAccessFor(access.capabilities, id));
  const photoSrc = canViewProfilePhoto(access.capabilities, id) ? await getProfilePhotoSrc(id) : null;
  const employeeName = `${appointment.employee.firstName} ${appointment.employee.lastName}`;
  const isActive = appointment.status === "ACTIVE";
  const seat = isActive && appointment.positionId && access.capabilities.can("people.manage") ? await getActingSeat(await requireSessionOrganizationId(), id, { positionId: appointment.positionId, from: appointment.startDate, to: appointment.endDate }) : null;
  const employeeHref = access.isSelfService ? "/me" : `/people/employees/${id}`;
  const toDate = (value: string | null) => (value ? new Date(`${value}T00:00:00.000Z`) : null);
  const removalBlockers = access.canManage
    ? await concurrentAppointmentRemovalBlockers({
        organizationId: await requireSessionOrganizationId(),
        employeeId: id,
        record: { id: appointment.id, positionId: appointment.positionId, startDate: toDate(appointment.startDate), endDate: toDate(appointment.endDate) },
      })
    : [];

  const band = (
    <RecordBand
      title={display.title}
      subtitle={access.isSelfService ? "Your acting appointment" : employeeName}
      icon={<UserCog />}
      chips={
        <>
          {display.chips.map((chip) => (
            <RecordBandChip key={chip.key} label={chip.label} tone={chip.tone} />
          ))}
        </>
      }
      actions={
        access.canManage && isActive ? (
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href={`/people/employees/${id}/contracts/appointments/${appointment.id}/edit`} />}
          >
            <Pencil />
            Edit
          </Button>
        ) : undefined
      }
    />
  );

  const rail = (
    <EmploymentQuickFacts
      groups={display.quickFacts}
      valueClassNames={display.valueClassNames}
      person={
        <QuickFactPerson
          name={employeeName}
          subtitle={`#${appointment.employee.employeeNumber}`}
          initials={personInitials(appointment.employee.firstName, appointment.employee.lastName)}
          photoSrc={photoSrc}
          href={access.showPeopleNav || access.isSelfService ? employeeHref : null}
        />
      }
    />
  );

  const renderWidget = (field: string) => {
    if (field === "period_timeline" && appointment.startDate && appointment.endDate) {
      return (
        <SpanBar
          start={appointment.startDate}
          end={appointment.endDate}
          startLabel={`Acting from ${formatDisplayDate(appointment.startDate)}`}
          endLabel={`Until ${formatDisplayDate(appointment.endDate)}`}
        />
      );
    }
    if (field === "milestones" || field === "period_timeline") {
      return <EmploymentMilestoneList milestones={display.milestones} />;
    }
    return null;
  };

  return (
    <BreadcrumbLabelOverridesProvider
      labels={{
        [`/people/employees/${id}`]: employeeName,
        [`/people/employees/${id}/contracts/appointments/${appointment.id}`]: appointment.internalReference,
      }}
    >
      <PageShell size="xl">
        <RecordShell band={band} rail={rail}>
          {appointment.substantive ? (
            <p className="py-1 text-sm text-muted-foreground" role="note">
              Substantive record unchanged:{" "}
              <Link
                href={`/people/employees/${id}/contracts/${appointment.substantive.contractId}`}
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                {appointment.substantive.jobTitle}
                {appointment.substantive.contractNumber ? ` · ${appointment.substantive.contractNumber}` : ""}
              </Link>
              . Payroll does not pay an acting allowance from this record.
            </p>
          ) : null}

          <EmploymentOverviewSections
            sections={display.sections}
            renderWidget={renderWidget}
            valueClassNames={display.valueClassNames}
          />

          {seat ? (
            <CalmCard icon={Route} title="Acting in the position">
              <div className="space-y-3 text-sm">
                <p className="text-muted-foreground">
                  {seat.held
                    ? "The position is planned or held for this appointment, so approvals and signing follow it for those days."
                    : "This record says they act. To let approvals and signing reach them, they also have to hold the position for those days."}
                </p>
                <Button size="sm" variant="outline" nativeButton={false} render={<Link href={seat.href} />}>{seat.held ? "Open" : "Let them hold the position"}</Button>
              </div>
            </CalmCard>
          ) : null}

          {access.canManage && isActive ? (
            <CalmCard icon={UserCog} title="End this appointment">
              <ConcurrentAppointmentClose
                employeeId={id}
                recordId={appointment.id}
                defaultEndDate={
                  appointment.endDate && appointment.endDate < todayIsoDate() ? appointment.endDate : todayIsoDate()
                }
                minDate={appointment.startDate}
              />
            </CalmCard>
          ) : null}

          {access.canManage ? (
            <div className="flex justify-end">
              <ConcurrentAppointmentRemove
                employeeId={id}
                recordId={appointment.id}
                reference={appointment.internalReference}
                blockers={removalBlockers}
              />
            </div>
          ) : null}
        </RecordShell>
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
