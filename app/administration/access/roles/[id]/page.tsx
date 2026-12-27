import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  Pencil,
  UsersRound,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import {
  HubEmptyState,
} from "@/src/components/layout/hub-ui";
import {
  activeStateBadgeVariant,
  recordStatusBadgeVariant,
} from "@/src/config/ui-colors";
import { RoleExplanationView } from "@/src/modules/admin/components/role-explanation-view";
import { RoleActions } from "@/src/modules/admin/components/role-actions";
import { getRoleProfile } from "@/src/modules/admin/data/get-access-administration";
import {
  PERMISSION_GROUP_ORDER,
  permissionGroupKey,
  permissionGroupLabel,
  type PermissionGroupKey,
} from "@/src/modules/admin/lib/permission-groups";
import { roleExplanation } from "@/src/modules/admin/lib/role-explanations";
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
  const explanation = roleExplanation(role.code);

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
          description={explanation?.summary ?? role.description ?? undefined}
          status={
            <div className="flex flex-wrap gap-2">
              <Badge variant={activeStateBadgeVariant(role.isActive)}>
                {role.isActive ? "In use" : "Old role"}
              </Badge>
              <Badge variant="outline">
                {role.isSystem ? "Built in" : "Your own role"}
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

      
        {!role.isActive ? (
          <p className="text-sm text-muted-foreground">
            This role is switched off. It gives nobody access and is kept for
            history only.
          </p>
        ) : null}

        {explanation ? (
          <RoleExplanationView explanation={explanation} className="max-w-4xl" />
        ) : null}

        <section>
          <div className="mb-4 flex items-center gap-2">
            <UsersRound className="size-4 text-muted-foreground" />
            <h2 className="text-[0.9375rem] font-semibold text-heading">
              {role.isActive ? "Who has this role" : "Who used to have it"}
            </h2>
          </div>

          {activeAssignments.length === 0 ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Nobody has this role.
              </p>
              {role.isActive ? (
                <p className="text-sm text-muted-foreground">
                  To give it to someone, open their account under{" "}
                  <Link
                    href="/administration/access"
                    className="font-medium text-foreground hover:underline"
                  >
                    Users and roles
                  </Link>{" "}
                  and choose Assign a role.
                </p>
              ) : null}
            </div>
          ) : (
            <div className="divide-y divide-border/70">
              {activeAssignments.map((assignment) => (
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

                  {!assignment.user.isActive ? (
                    <Badge variant="outline">Account closed</Badge>
                  ) : role.isActive ? (
                    <Badge variant={recordStatusBadgeVariant(assignment.status)}>
                      {label(assignment.status)}
                    </Badge>
                  ) : null}
                </Link>
              ))}
            </div>
          )}
        </section>

        <details className="border-t border-border pt-4" open={role.isActive && !explanation}>
          <summary className="cursor-pointer text-sm font-medium">
            Every permission in this role ({role.permissions.length})
          </summary>
          <p className="mt-2 mb-5 text-sm text-muted-foreground">
            The full technical list.
            {role.isSystem
              ? " Built-in roles can't be changed. To make your own version, duplicate this one from the menu."
              : ""}
          </p>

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
        </details>
      </SettingsSectionChrome>
    </>
  );
}
