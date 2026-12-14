import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin } from "lucide-react";

import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import { CollectionTemplate, DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { WorkLocationSelect } from "@/src/modules/communication/announcements/components/work-location-select";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export const metadata: Metadata = {
  title: "Where people work",
};

export const dynamic = "force-dynamic";

/**
 * Where each person works, for the announcement "location" audience. Stored
 * in its own table (core.employee_work_locations); employee records are not
 * changed. Board members are not listed (never in an audience).
 */
export default async function WorkLocationsPage() {
  const [user, capabilities] = await Promise.all([requireCurrentUser(), getUserCapabilities()]);
  if (!capabilities?.can("people.manage")) notFound();

  const [employees, locations, assigned] = await Promise.all([
    prisma.employee.findMany({
      where: {
        organizationId: user.organizationId,
        isArchived: false,
        employmentStatus: { notIn: ["TERMINATED", "RETIRED", "INACTIVE"] },
        ...staffOnlyEmployeeWhere(),
      },
      select: { id: true, firstName: true, lastName: true, employeeNumber: true, department: { select: { name: true } } },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    prisma.location.findMany({
      where: { organizationId: user.organizationId, status: "ACTIVE" },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.employeeWorkLocation.findMany({
      where: { organizationId: user.organizationId },
      select: { employeeId: true, locationId: true },
    }),
  ]);
  const locationOf = new Map(assigned.map((a) => [a.employeeId, a.locationId]));
  const rows = employees.map((e) => ({
    id: e.id,
    name: `${e.firstName} ${e.lastName}`,
    number: e.employeeNumber,
    department: e.department?.name ?? "—",
    locationId: locationOf.get(e.id) ?? null,
  }));

  return (
    <CollectionTemplate
      title="Where people work"
      description="Where each person works, so announcements can go to one location. Changes save straight away and are audited."
      summary={`${rows.filter((r) => r.locationId).length} of ${rows.length} set`}
    >
      {locations.length === 0 ? (
        <EmptyState
          icon={MapPin}
          title="No locations yet"
          description="Add your sites and buildings in Settings → Locations first."
          action={
            capabilities.can("assets.manage") ? (
              <Button nativeButton={false} variant="outline" render={<Link href="/assets/locations" />}>
                Open Locations
              </Button>
            ) : undefined
          }
        />
      ) : (
        <DataTable
          caption="Work location per person"
          rows={rows}
          getRowId={(row) => row.id}
          url={{ basePath: "/announcements/work-locations", params: {} }}
          columns={[
            {
              id: "name",
              header: "Person",
              card: "title",
              cell: (row) => (
                <div>
                  <p className="font-medium">{row.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.number} · {row.department}
                  </p>
                </div>
              ),
            },
            {
              id: "location",
              header: "Work location",
              cell: (row) => (
                <WorkLocationSelect employeeId={row.id} employeeName={row.name} locationId={row.locationId} locations={locations} />
              ),
            },
          ]}
        />
      )}
    </CollectionTemplate>
  );
}
