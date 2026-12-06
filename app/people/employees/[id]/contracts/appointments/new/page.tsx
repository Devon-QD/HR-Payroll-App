import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ConcurrentAppointmentForm } from "@/src/modules/employment-config/components/concurrent-appointment-form";
import { getConcurrentFormSetup } from "@/src/modules/employment-config/data/get-concurrent-appointments";
import { getScopedEmployee } from "@/src/modules/employment-config/data/get-scoped-employee";
import { requireContractManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "New Acting Appointment",
};

export const dynamic = "force-dynamic";

export default async function NewConcurrentAppointmentPage({ params }: { params: Promise<{ id: string }> }) {
  await requireContractManageAccess();
  const { id } = await params;
  const employee = await getScopedEmployee(id);
  if (!employee) notFound();
  const setup = await getConcurrentFormSetup(id, null);
  if (!setup || setup.employment.models.length === 0) notFound();
  return (
    <ConcurrentAppointmentForm
      employee={employee}
      setup={setup}
      recordId={null}
      cancelHref={`/people/employees/${id}/contracts`}
    />
  );
}
