import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  CalendarDays,
  KeyRound,
  Mail,
  Pencil,
  ShieldCheck,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { OverflowMenu } from "@/src/components/overflow-menu";
import {
  recordStatusBadgeVariant,
} from "@/src/config/ui-colors";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { AssignUserRoleForm } from "@/src/modules/admin/components/assign-user-role-form";
import { ResetUserMfaForm } from "@/src/modules/admin/components/reset-user-mfa-form";
import {
  getAssignableRoles,
  getUserAccess,
} from "@/src/modules/admin/data/get-user-access";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";

export const metadata: Metadata = {
  title: "User account",
};

export const dynamic = "force-dynamic";

type UserAccountPageProps = {
  params: Promise<{
    id: string;
  }>;
};

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function dateTime(value: Date | null): string {
  return formatDisplayDateTime(value, { fallback: "Not recorded" });
}

function dateOnly(value: Date | null): string {
  return formatDisplayDate(value, { fallback: "Open-ended" });
}

function Detail({ labelText, value }: { labelText: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{labelText}</p>
      <p className="mt-1 whitespace-pre-wrap text-sm font-medium">{value}</p>
    </div>
  );
}

export default async function UserAccountPage({
  params,
}: UserAccountPageProps) {
  const actor = await requireActor(
    "administration.view",
    "identity.user.view",
    "identity.user.update",
  );
  if (!actor.ok) {
    notFound();
  }

  const { id } = await params;
  const user = await getUserAccess(id);
  const canResetMfa =
    actor.ok &&
    actor.actor.canAny("administration.manage", "identity.user.update") &&
    actor.actor.userId !== id;

  if (!user) {
    notFound();
  }

  const roles = await getAssignableRoles(user.organizationId);

  const activeAssignments = user.assignments.filter(
    (assignment) =>
      assignment.roleIsActive &&
      (assignment.status === "ACTIVE" || assignment.status === "PENDING"),
  );

  return (
    <>
      <BreadcrumbRecordName href={`/administration/access/users/${id}`} name={`${user.firstName} ${user.lastName}`} />
      <SettingsSectionChrome
          code={user.employee?.employeeNumber || undefined}
          title={`${user.firstName} ${user.lastName}`}
          section="User"
          description={user.email}
          status={
            <div className="flex flex-wrap gap-2">
              <Badge
                variant={
                  user.status === "ACTIVE" && user.isActive
                    ? "success"
                    : recordStatusBadgeVariant(user.status)
                }
              >
                {label(user.status)}
              </Badge>
            </div>
          }
          actions={
            <div className="flex flex-wrap gap-2">
              <Button
                nativeButton={false}
                render={
                  <Link href={`/administration/access/users/${user.id}/edit`} />
                }
              >
                <Pencil />
                Edit user access
              </Button>
              <OverflowMenu
                label="User access actions"
                items={[
                  {
                    key: "reset-password",
                    label: "Reset password",
                    href: `/administration/access/users/${user.id}/edit#reset-password`,
                  },
                  {
                    key: "assign-role",
                    label: "Assign role",
                    href: "#assign-role",
                  },
                ]}
              />
            </div>
          }
        >


      
        {user.employee ? (
          <p className="text-sm text-muted-foreground">
            Linked employee:{" "}
            <Link
              href={`/people/employees/${user.employee.id}`}
              className="font-medium text-foreground hover:underline"
            >
              {user.employee.lastName}, {user.employee.firstName} ·{" "}
              {user.employee.employeeNumber}
            </Link>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">No linked employee record.</p>
        )}


        <section>
          <div className="mb-4 flex items-center gap-2">
            <Mail className="size-4 text-muted-foreground" />
            <h2 className="text-[0.9375rem] font-semibold text-heading">
              Account information
            </h2>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <Detail labelText="First name" value={user.firstName} />
            <Detail labelText="Last name" value={user.lastName} />
            <Detail labelText="Email address" value={user.email} />
            <Detail labelText="Account status" value={label(user.status)} />
            <Detail
              labelText="Account enabled"
              value={user.isActive ? "Yes" : "No"}
            />
            <Detail
              labelText="Email verified"
              value={dateTime(user.emailVerifiedAt)}
            />
          </div>
        </section>

        <section>
          <div className="mb-4 flex items-center gap-2">
            <ShieldCheck className="size-4 text-muted-foreground" />
            <h2 className="text-[0.9375rem] font-semibold text-heading">
              Security information
            </h2>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <Detail labelText="Last login" value={dateTime(user.lastLoginAt)} />
            <Detail
              labelText="Failed login attempts"
              value={String(user.failedLoginAttempts)}
            />
            <Detail labelText="Locked until" value={dateTime(user.lockedUntil)} />
            <Detail
              labelText="Must change password"
              value={user.mustChangePassword ? "Yes" : "No"}
            />
            <Detail labelText="Last updated" value={dateTime(user.updatedAt)} />
            <Detail
              labelText="Two-step verification"
              value={
                user.mfaEnabledAt
                  ? `On since ${dateTime(user.mfaEnabledAt)}`
                  : "Not set up"
              }
            />
          </div>
          {user.mfaEnabledAt && canResetMfa ? (
            <div className="mt-4">
              <ResetUserMfaForm userId={user.id} />
            </div>
          ) : null}
        </section>

        <section>
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="size-4 text-muted-foreground" />
              <h2 className="text-[0.9375rem] font-semibold text-heading">
                Role assignments
              </h2>
            </div>

            <span className="text-xs text-muted-foreground">
              {activeAssignments.length} active or pending
            </span>
          </div>

          {user.assignments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No role assignments exist for this user. Use Assign a role below to
              grant access.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="phone-cards w-full min-w-200 text-left text-sm">
                <thead className="border-b border-border text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-3 font-medium">Role</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                    <th className="px-3 py-3 font-medium">Effective from</th>
                    <th className="px-3 py-3 font-medium">Effective until</th>
                    <th className="px-3 py-3 font-medium">Assigned</th>
                    <th className="px-3 py-3 font-medium">Reason</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-border">
                  {user.assignments.map((assignment) => (
                    <tr key={assignment.id} className="hover:bg-muted/30">
                      <td className="px-3 py-3">
                        <Link
                          href={`/administration/access/roles/${assignment.roleId}`}
                          className="font-medium text-primary hover:underline"
                        >
                          {assignment.roleName}
                        </Link>
                        {!assignment.roleIsActive ? (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Old role: gives no access
                          </p>
                        ) : null}
                      </td>

                      <td data-label="Status" className="px-3 py-3">
                        <Badge
                          variant={recordStatusBadgeVariant(assignment.status)}
                        >
                          {label(assignment.status)}
                        </Badge>
                      </td>

                      <td data-label="Effective from" className="px-3 py-3">
                        {dateOnly(assignment.effectiveFrom)}
                      </td>

                      <td data-label="Effective until" className="px-3 py-3">
                        {dateOnly(assignment.effectiveUntil)}
                      </td>

                      <td data-label="Assigned" className="px-3 py-3">
                        {dateTime(assignment.assignedAt)}
                      </td>

                      <td data-label="Reason" className="max-w-72 px-3 py-3 text-muted-foreground">
                        {assignment.reason ?? "Not provided"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <AssignUserRoleForm
          userId={user.id}
          roles={roles}
          assignedRoleIds={activeAssignments.map(
            (assignment) => assignment.roleId,
          )}
        />

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <CalendarDays className="size-3.5" />
            Account details and role revocation are available under Edit user
            access.
          </p>

          <Button
            nativeButton={false}
            variant="outline"
            render={
              <Link href={`/administration/access/users/${user.id}/edit`} />
            }
          >
            <Pencil />
            Edit user access
          </Button>
        </footer>
      </SettingsSectionChrome>
    </>
  );
}
