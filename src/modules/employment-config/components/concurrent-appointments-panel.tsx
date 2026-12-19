import Link from "next/link";
import { UserCog } from "lucide-react";

import { CalmCard } from "@/src/components/record/detail";
import { Term } from "@/src/components/ui/term";
import { formatDisplayDate } from "@/src/lib/format";
import type { ConcurrentAppointmentListItem } from "@/src/modules/employment-config/data/get-concurrent-appointments";

/**
 * Acting / concurrent appointments beside the contract history. Renders
 * nothing when the employee has none, so the tab is unchanged for them.
 */
export function ConcurrentAppointmentsPanel({
  employeeId,
  appointments,
}: {
  employeeId: string;
  appointments: ConcurrentAppointmentListItem[];
}) {
  if (appointments.length === 0) return null;
  return (
    <CalmCard icon={UserCog} title={<Term code="ACTING">Acting appointments</Term>}>
      <ul className="divide-y divide-border">
        {appointments.map((appointment) => (
          <li key={appointment.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0">
              <Link
                href={`/people/employees/${employeeId}/contracts/appointments/${appointment.id}`}
                className="text-sm font-medium text-heading underline-offset-4 hover:underline"
              >
                {appointment.modelName}: {appointment.title}
              </Link>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {appointment.internalReference}
                {appointment.departmentName ? ` · ${appointment.departmentName}` : ""}
                {appointment.substantiveTitle ? ` · substantive: ${appointment.substantiveTitle}` : ""}
              </p>
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {appointment.startDate ? formatDisplayDate(appointment.startDate) : "—"} –{" "}
              {appointment.endDate ? formatDisplayDate(appointment.endDate) : "open"} ·{" "}
              <span className="font-medium text-foreground">{appointment.statusLabel}</span>
            </p>
          </li>
        ))}
      </ul>
    </CalmCard>
  );
}
