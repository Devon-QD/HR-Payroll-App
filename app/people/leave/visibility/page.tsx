import type { Metadata } from "next";
import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { LeaveCalendarVisibilityForm } from "@/src/modules/hr/components/leave-calendar-visibility-form";
import { loadLeaveCalendarVisibility } from "@/src/modules/hr/data/get-leave-calendar";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export const metadata: Metadata = { title: "Who sees whose leave" };
export const dynamic = "force-dynamic";

/** Settings → Leave → Who's Out visibility, with the reporting-line gaps that affect it. */
export default async function LeaveCalendarVisibilityPage() {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;

  const [current, employees, roles] = await Promise.all([
    loadLeaveCalendarVisibility(organizationId),
    prisma.employee.findMany({
      where: {
        organizationId,
        isArchived: false,
        employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] },
        ...staffOnlyEmployeeWhere(),
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      select: {
        id: true,
        firstName: true,
        lastName: true,
        position: { select: { id: true, title: true, reportsToPositionId: true } },
        assignments: {
          where: { isCurrent: true },
          take: 1,
          select: { position: { select: { id: true, title: true, reportsToPositionId: true } } },
        },
      },
      take: 5000,
    }),
    prisma.role.findMany({
      where: {
        organizationId,
        isActive: true,
        permissions: { some: { permission: { code: { in: ["leave.manage", "leave.view_all"] }, isActive: true } } },
      },
      orderBy: { name: "asc" },
      select: {
        name: true,
        users: { where: { status: "ACTIVE", revokedAt: null }, select: { userId: true } },
      },
    }),
  ]);

  const noPosition: string[] = [];
  const topPositions = new Map<string, { title: string; people: string[] }>();
  for (const e of employees) {
    const position = e.assignments[0]?.position ?? e.position;
    const name = `${e.firstName} ${e.lastName}`;
    if (!position) {
      noPosition.push(name);
    } else if (!position.reportsToPositionId) {
      const entry = topPositions.get(position.id) ?? { title: position.title, people: [] };
      entry.people.push(name);
      topPositions.set(position.id, entry);
    }
  }

  return (
    <SettingsSectionChrome
      title="Who sees whose leave"
      description="Who can see whose leave on the Who's Out calendar. Applies straight away; leave itself is not changed."
    >
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        {current.saved ? null : (
          <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground" data-testid="whos-out-visibility-unsaved">
            Not set yet: until you save, the calendar works as before (staff see their department; approvers
            see everyone).
          </p>
        )}
        <LeaveCalendarVisibilityForm current={current} />
        <div className="space-y-1.5 border-t border-border pt-4 text-sm text-muted-foreground">
          <p className="font-medium text-heading">Always, whatever you choose</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>People see their own leave, and leave they are covering.</li>
            <li>
              HR (anyone who manages leave) and anyone given &ldquo;See everyone&apos;s leave on Who&apos;s
              Out&rdquo; see everyone, and can filter by department or see the whole organisation. The
              Executive role has it; give it to any other role in{" "}
              <Link href="/administration/access?tab=roles" className="underline underline-offset-2">
                Users &amp; roles
              </Link>
              .
            </li>
            <li>
              Reasons and medical notes never show. Where someone sees only names and dates, sick leave shows
              simply as &ldquo;Leave&rdquo;.
            </li>
            <li>Team cover counts only include the people the viewer can see.</li>
          </ul>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5" data-testid="whos-out-visibility-roles">
        <h2 className="text-sm font-semibold text-heading">Roles that see everyone</h2>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {roles.map((role) => (
            <li key={role.name} className="flex justify-between gap-3 rounded-md bg-muted/50 px-3 py-1.5">
              <span>{role.name}</span>
              <span className="text-muted-foreground tabular-nums">
                {role.users.length} {role.users.length === 1 ? "person" : "people"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5" data-testid="whos-out-visibility-gaps">
        <h2 className="text-sm font-semibold text-heading">Reporting line check</h2>
        <p className="text-sm text-muted-foreground">
          Managers see the people below them through each position&apos;s &ldquo;reports to&rdquo;. People
          below a gap are seen only by HR and those who see everyone.{" "}
          <Link href="/people/structure/positions" className="underline underline-offset-2">
            Edit positions
          </Link>
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <p className="text-sm font-medium text-heading">Positions that report to no one</p>
            <p className="text-xs text-muted-foreground">The top of the organisation belongs here; anyone else is a gap.</p>
            <ul className="mt-2 space-y-1 text-sm">
              {[...topPositions.values()].map((p) => (
                <li key={p.title}>
                  <span className="font-medium">{p.title}</span>
                  <span className="text-muted-foreground"> · {p.people.join(", ")}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-sm font-medium text-heading">Staff with no position</p>
            {noPosition.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">None.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {noPosition.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </SettingsSectionChrome>
  );
}
