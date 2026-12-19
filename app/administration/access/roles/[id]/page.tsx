import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  KeyRound,
  Pencil,
  ShieldCheck,
  UsersRound,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import {
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
} from "@/src/components/layout/hub-ui";
import {
  activeStateBadgeVariant,
  recordStatusBadgeVariant,
} from "@/src/config/ui-colors";
import { RoleActions } from "@/src/modules/admin/components/role-actions";
import { getRoleProfile } from "@/src/modules/admin/data/get-access-administration";
import {
  PERMISSION_GROUP_ORDER,
  permissionGroupKey,
  permissionGroupLabel,
  type PermissionGroupKey,
} from "@/src/modules/admin/lib/permission-groups";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "Role",
};

export const dynamic = "force-dynamic";

type RolePageProps = {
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

function dateTime(value: Date): string {
  return value.toISOString().replace("T", " ").slice(0, 19);
}

export default async function RolePage({ params }: RolePageProps) {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  if (!capabilities.can("administration.view")) notFound();
  const { id } = await params;
  const role = await getRoleProfile(id);

  if (!role) {
    notFound();
  }

  const activeAssignments = role.assignments.filter(
    (assignment) =>
      assignment.status === "ACTIVE" || assignment.status === "PENDING",
  );

  const groupedPermissions = (() => {
    const groups = new Map<
      PermissionGroupKey,
      typeof role.permissions
    >();

    for (const permission of role.permissions) {
      const key = permissionGroupKey(permission);
      const list = groups.get(key) ?? [];
      list.push(permission);
      groups.set(key, list);
    }

    return PERMISSION_GROUP_ORDER.filter((key) => groups.has(key)).map(
      (key) => ({
        key,
        label: permissionGroupLabel(key),
        permissions: groups.get(key) ?? [],
      }),
    );
  })();

  return (
    <>
      <BreadcrumbRecordName href={`/administration/access/roles/${role.id}`} name={role.name} />
      <SettingsSectionChrome
          code={role.code}
          title={role.name}
          section="Role"
          description={role.description || "Security role identity, permissions and user assignments."}
          status={
            <div className="flex flex-wrap gap-2">
              <Badge variant={activeStateBadgeVariant(role.isActive)}>
                {role.isActive ? "Active" : "Inactive"}
              </Badge>
              <Badge variant="outline">
                {role.isSystem ? "System role" : "Custom role"}
              </Badge>
            </div>
          }
          actions={
            <div className="flex flex-wrap gap-2">
              {!role.isSystem && (
                <Button
                  nativeButton={false}
                  render={
                    <Link href={`/administration/access/roles/${role.id}/edit`} />
                  }
                >
                  <Pencil />
                  Edit role
                </Button>
              )}
              <RoleActions
                roleId={role.id}
                roleName={role.name}
                isSystem={role.isSystem}
                assignmentCount={activeAssignments.length}
              />
            </div>
          }
        >

      
        {role.isSystem ? (
          <p className="text-sm text-muted-foreground">
            Built-in system role — not editable or deletable. Duplicate as a custom
            role to customize permissions.
          </p>
        ) : null}


        <HubMetricGrid columns={4}>
          <HubMetricTile
            label="Permissions"
            value={role.permissions.length}
            icon={KeyRound}
          />
          <HubMetricTile
            label="User assignments"
            value={role.assignments.length}
            icon={UsersRound}
          />
          <HubMetricTile
            label="Created"
            value={dateTime(role.createdAt)}
            icon={ShieldCheck}
          />
          <HubMetricTile
            label="Last updated"
            value={dateTime(role.updatedAt)}
            icon={ShieldCheck}
          />
        </HubMetricGrid>

        <section>
          <div className="mb-4 flex items-center gap-2">
            <KeyRound className="size-4 text-muted-foreground" />
            <h2 className="text-[0.9375rem] font-semibold text-heading">
              Permissions
            </h2>
          </div>

          {role.permissions.length === 0 ? (
            <HubEmptyState message="No permissions are assigned to this role." />
          ) : (
            <div className="space-y-8">
              {groupedPermissions.map((group) => (
                <section key={group.key}>
                  <h3 className="mb-3 text-[0.9375rem] font-semibold text-heading">
                    {group.label}
                  </h3>

                  <div className="grid gap-3 md:grid-cols-2">
                    {group.permissions.map((permission) => (
                      <article
                        key={permission.id}
                        className="rounded-xl border border-border p-4"
                      >
                        <p className="text-sm font-medium">{permission.name}</p>
                        <p className="mt-1 font-mono text-xs text-muted-foreground">
                          {permission.code}
                        </p>
                        {permission.description && (
                          <p className="mt-2 text-xs text-muted-foreground">
                            {permission.description}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </section>

        <section>
          <div className="mb-4 flex items-center gap-2">
            <UsersRound className="size-4 text-muted-foreground" />
            <h2 className="text-[0.9375rem] font-semibold text-heading">
              Assigned users
            </h2>
          </div>

          {role.assignments.length === 0 ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                This role is not assigned to any users.
              </p>
              <p className="text-sm text-muted-foreground">
                To grant this role, open a user under{" "}
                <Link
                  href="/administration/access"
                  className="font-medium text-foreground hover:underline"
                >
                  Users and Roles
                </Link>{" "}
                and use Assign a role (built-in and custom roles appear in the
                picker).
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border/70">
              {role.assignments.map((assignment) => (
                <Link
                  key={assignment.id}
                  href={`/administration/access/users/${assignment.user.id}`}
                  className="flex items-center justify-between gap-4 py-4 hover:bg-muted/20"
                >
                  <div>
                    <p className="text-sm font-medium">
                      {assignment.user.firstName} {assignment.user.lastName}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {assignment.user.email}
                    </p>
                  </div>

                  <Badge variant={recordStatusBadgeVariant(assignment.status)}>
                    {label(assignment.status)}
                  </Badge>
                </Link>
              ))}
            </div>
          )}
        </section>
      </SettingsSectionChrome>
    </>
  );
}
