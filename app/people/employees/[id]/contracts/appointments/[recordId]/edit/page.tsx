import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ConcurrentAppointmentForm } from "@/src/modules/employment-config/components/concurrent-appointment-form";
import {
  getConcurrentAppointment,
  getConcurrentFormSetup,
} from "@/src/modules/employment-config/data/get-concurrent-appointments";
import { getScopedEmployee } from "@/src/modules/employment-config/data/get-scoped-employee";
import { requireContractManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "Edit Acting Appointment",
};

export const dynamic = "force-dynamic";

export default async function EditConcurrentAppointmentPage({
  params,
}: {
  params: Promise<{ id: string; recordId: string }>;
}) {
  await requireContractManageAccess();
  const { id, recordId } = await params;
  const employee = await getScopedEmployee(id);
  if (!employee) notFound();
  const appointment = await getConcurrentAppointment(id, recordId);
  if (!appointment || appointment.status !== "ACTIVE") notFound();
  const setup = await getConcurrentFormSetup(id, appointment);
  if (!setup) notFound();
  return (
    <ConcurrentAppointmentForm
      employee={employee}
      setup={setup}
      recordId={appointment.id}
      cancelHref={`/people/employees/${id}/contracts/appointments/${appointment.id}`}
    />
  );
}
