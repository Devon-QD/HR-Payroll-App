import Link from "next/link";

import { DataTable } from "@/src/components/app/collection";
import { DecideButton } from "@/src/core/dashboard/decision-queue";
import { formatDisplayDate } from "@/src/lib/format";
import { ChangeLines } from "@/src/modules/hr/components/my-details-changes";
import type { ChangeRequestRow } from "@/src/modules/hr/data/get-employee-change-requests";

/** Personal details: old and new side by side, decided in the side panel one after another. */
export function PersonalChangeList({ rows, viewerUserId, viewerEmployeeId }: { rows: ChangeRequestRow[]; viewerUserId: string; viewerEmployeeId: string | null }) {
  return (
    <DataTable
      caption="Waiting"
      rows={rows}
      getRowId={(row) => row.id}
      fixedLayout
      columns={[
        {
          id: "person",
          header: "Person",
          interactive: true,
          headerClassName: "w-[24%]",
          cell: (row) => (
            <div data-testid="change-request-row">
              <Link href={`/people/employees/${row.employee.id}`} className="font-medium hover:underline">
                {row.employee.name}
              </Link>
              <p className="text-xs text-muted-foreground">
                #{row.employee.number} · asked {formatDisplayDate(row.createdAt.slice(0, 10))}
              </p>
            </div>
          ),
        },
        {
          id: "change",
          header: "Now, and what it changes to",
          interactive: true,
          cell: (row) => (
            <div className="space-y-1">
              <ChangeLines row={row} />
              {row.note ? <p className="text-sm text-muted-foreground">&ldquo;{row.note}&rdquo;</p> : null}
            </div>
          ),
        },
        {
          id: "decide",
          header: <span className="sr-only">Decide</span>,
          label: "",
          align: "end",
          interactive: true,
          headerClassName: "w-40",
          cell: (row) =>
            row.requestedByUserId === viewerUserId || row.employee.id === viewerEmployeeId ? (
              <p className="text-xs text-muted-foreground">Someone else decides changes to your own record.</p>
            ) : (
              <DecideButton id={`change-${row.id}`} name={row.employee.name} />
            ),
        },
      ]}
    />
  );
}
