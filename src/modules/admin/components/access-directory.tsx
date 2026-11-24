import Link from "next/link";
import { Plus, ShieldCheck, UserRound } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  DirectoryDesktopOnly,
  DirectoryListCard,
  DirectoryMobileList,
  HubAttentionStrip,
  HubEmptyState,
} from "@/src/components/layout/hub-ui";
import {
  activeStateBadgeVariant,
  recordStatusBadgeVariant,
} from "@/src/config/ui-colors";
import { formatDisplayDateTime } from "@/src/lib/format";
import type {
  AccessRoleListItem,
  AccessUserListItem,
} from "@/src/modules/admin/data/get-access-administration";
import { AdministrationNav } from "./administration-nav";

export type AccessDirectoryTab = "users" | "roles";
export type AccessUserFilter = "no-roles" | "inactive";

type AccessDirectoryProps = {
  users: AccessUserListItem[];
  roles: AccessRoleListItem[];
  tab: AccessDirectoryTab;
  userFilter: AccessUserFilter | null;
};

function accessHref(params: {
  tab?: AccessDirectoryTab;
  filter?: AccessUserFilter | null;
}): string {
  const query = new URLSearchParams();
  const tab = params.tab ?? "users";
  if (tab !== "users") {
    query.set("tab", tab);
  }
  if (tab === "users" && params.filter) {
    query.set("filter", params.filter);
  }
  const encoded = query.toString();
  return encoded ? `/administration/access?${encoded}` : "/administration/access";
}

function formatStatus(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function isUserActive(user: AccessUserListItem): boolean {
  return user.isActive && user.status === "ACTIVE";
}

function AttentionChip({
  href,
  label,
  count,
  active = false,
}: {
  href: string;
  label: string;
  count: number;
  active?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors",
        active
          ? "border-warning/40 bg-warning/15 font-medium text-warning-foreground dark:text-warning"
          : "border-warning/40 bg-background/60 text-warning-foreground dark:text-warning hover:bg-warning/10",
      )}
    >
      <span>{label}</span>
      <span className="tabular-nums opacity-80">{count}</span>
    </Link>
  );
}

function UserRoleBadges({ user }: { user: AccessUserListItem }) {
  if (user.roles.length === 0) {
    return <span className="text-xs text-muted-foreground">No roles</span>;
  }

  const visible = user.roles.slice(0, 3);
  const overflow = user.roles.length - visible.length;

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {visible.map((role) => (
        <Badge key={role.id} variant="outline" className="font-normal">
          {role.name}
        </Badge>
      ))}
      {overflow > 0 ? (
        <span className="text-xs text-muted-foreground">+{overflow}</span>
      ) : null}
    </span>
  );
}

function UserStatusBadge({ user }: { user: AccessUserListItem }) {
  return (
    <Badge
      variant={
        isUserActive(user)
          ? "success"
          : recordStatusBadgeVariant(user.status)
      }
    >
      {formatStatus(user.status)}
    </Badge>
  );
}

export function AccessDirectory({
  users,
  roles,
  tab,
  userFilter,
}: AccessDirectoryProps) {
  const usersWithoutRoles = users.filter((user) => user.roleCount === 0);
  const inactiveUsers = users.filter((user) => !isUserActive(user));

  const filteredUsers =
    userFilter === "no-roles"
      ? usersWithoutRoles
      : userFilter === "inactive"
        ? inactiveUsers
        : users;

  const attentionChips = [
    usersWithoutRoles.length > 0
      ? {
          key: "no-roles" as const,
          label: "No roles",
          count: usersWithoutRoles.length,
          href: accessHref({
            tab: "users",
            filter: userFilter === "no-roles" ? null : "no-roles",
          }),
          active: userFilter === "no-roles",
        }
      : null,
    inactiveUsers.length > 0
      ? {
          key: "inactive" as const,
          label: "Inactive accounts",
          count: inactiveUsers.length,
          href: accessHref({
            tab: "users",
            filter: userFilter === "inactive" ? null : "inactive",
          }),
          active: userFilter === "inactive",
        }
      : null,
  ].filter(Boolean) as Array<{
    key: AccessUserFilter;
    label: string;
    count: number;
    href: string;
    active: boolean;
  }>;

  const showUsers = tab === "users";

  return (
    <PageShell size="lg">
      <AdministrationNav />

      <PageHeader
        title="Users and Roles"
        description="Manage platform accounts and security role assignments."
        backHref="/administration"
        backLabel="Administration"
        actions={
          <PageActionsEnd>
            <Button
              nativeButton={false}
              render={<Link href="/administration/access/roles/new" />}
            >
              <Plus />
              Create role
            </Button>
          </PageActionsEnd>
        }
      />

      <div
        role="tablist"
        aria-label="Users or roles"
        className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-border/70 bg-muted/30 p-1"
      >
        {(
          [
            {
              value: "users" as const,
              label: "Users",
              count: users.length,
              icon: UserRound,
            },
            {
              value: "roles" as const,
              label: "Roles",
              count: roles.length,
              icon: ShieldCheck,
            },
          ] as const
        ).map((segment) => {
          const active = tab === segment.value;
          const Icon = segment.icon;

          return (
            <Link
              key={segment.value}
              href={accessHref({
                tab: segment.value,
                filter: segment.value === "users" ? userFilter : null,
              })}
              role="tab"
              aria-selected={active}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors",
                active
                  ? "bg-background font-medium text-foreground shadow-xs"
                  : "text-muted-foreground hover:bg-background/70 hover:text-foreground",
              )}
            >
              <Icon className="size-3.5 shrink-0 opacity-70" />
              <span>{segment.label}</span>
              <span
                className={cn(
                  "tabular-nums text-xs",
                  active
                    ? "text-muted-foreground"
                    : "text-muted-foreground/80",
                )}
              >
                {segment.count}
              </span>
            </Link>
          );
        })}
      </div>

      {showUsers && attentionChips.length > 0 ? (
        <HubAttentionStrip className="flex flex-wrap items-center gap-2">
          <span className="mr-1 font-medium">Needs attention</span>
          {attentionChips.map((chip) => (
            <AttentionChip
              key={chip.key}
              href={chip.href}
              label={chip.label}
              count={chip.count}
              active={chip.active}
            />
          ))}
        </HubAttentionStrip>
      ) : null}

      {showUsers && userFilter ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4 text-sm">
          <p className="text-muted-foreground">
            {userFilter === "no-roles"
              ? "Showing accounts with no assigned roles."
              : "Showing inactive or non-active accounts."}
          </p>
          <Link
            href={accessHref({ tab: "users" })}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            Clear filter
          </Link>
        </div>
      ) : null}

      {showUsers ? (
        <section aria-labelledby="users-heading">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex items-center gap-2">
              <UserRound className="size-4 text-muted-foreground" />
              <h2
                id="users-heading"
                className="text-sm font-semibold tracking-wide uppercase"
              >
                Users
              </h2>
              <span className="text-xs tabular-nums text-muted-foreground">
                {filteredUsers.length}
              </span>
            </div>
          </div>

          {filteredUsers.length === 0 ? (
            <HubEmptyState
              message={
                userFilter
                  ? "No accounts match this filter."
                  : "No user accounts configured."
              }
            />
          ) : (
            <>
              <DirectoryMobileList>
                {filteredUsers.map((user) => {
                  const href = `/administration/access/users/${user.id}`;
                  const roleLabel =
                    user.roles.length === 0
                      ? "No roles"
                      : user.roles
                          .slice(0, 2)
                          .map((role) => role.name)
                          .join(", ") +
                        (user.roles.length > 2
                          ? ` +${user.roles.length - 2}`
                          : "");

                  return (
                    <DirectoryListCard
                      key={user.id}
                      href={href}
                      title={`${user.firstName} ${user.lastName}`}
                      subtitle={user.email}
                      meta={[
                        roleLabel,
                        user.lastLoginAt
                          ? `Last login ${formatDisplayDateTime(user.lastLoginAt)}`
                          : "Never logged in",
                      ].join(" · ")}
                      badges={<UserStatusBadge user={user} />}
                    />
                  );
                })}
              </DirectoryMobileList>

              <DirectoryDesktopOnly>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-3 font-medium">User</th>
                        <th className="px-3 py-3 font-medium">Email</th>
                        <th className="px-3 py-3 font-medium">Roles</th>
                        <th className="px-3 py-3 font-medium">Status</th>
                        <th className="px-3 py-3 font-medium">Last login</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredUsers.map((user) => {
                        const href = `/administration/access/users/${user.id}`;

                        return (
                          <tr key={user.id} className="hover:bg-muted/30">
                            <td className="px-3 py-3">
                              <Link
                                href={href}
                                className="font-medium text-primary hover:underline"
                              >
                                {user.firstName} {user.lastName}
                              </Link>
                            </td>
                            <td className="px-3 py-3">
                              <Link
                                href={href}
                                className="hover:underline"
                              >
                                {user.email}
                              </Link>
                            </td>
                            <td className="px-3 py-3">
                              <UserRoleBadges user={user} />
                            </td>
                            <td className="px-3 py-3">
                              <UserStatusBadge user={user} />
                            </td>
                            <td className="px-3 py-3 text-xs text-muted-foreground">
                              {user.lastLoginAt
                                ? formatDisplayDateTime(user.lastLoginAt)
                                : "Never"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </DirectoryDesktopOnly>
            </>
          )}
        </section>
      ) : (
        <section aria-labelledby="roles-heading">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-muted-foreground" />
              <h2
                id="roles-heading"
                className="text-sm font-semibold tracking-wide uppercase"
              >
                Roles
              </h2>
              <span className="text-xs tabular-nums text-muted-foreground">
                {roles.length}
              </span>
            </div>
          </div>

          {roles.length === 0 ? (
            <HubEmptyState message="No roles configured." />
          ) : (
            <>
              <DirectoryMobileList>
                {roles.map((role) => {
                  const href = `/administration/access/roles/${role.id}`;

                  return (
                    <DirectoryListCard
                      key={role.id}
                      href={href}
                      title={role.name}
                      subtitle={role.code}
                      meta={`${role.permissionCount} permission${role.permissionCount === 1 ? "" : "s"} · ${role.userCount} user${role.userCount === 1 ? "" : "s"}`}
                      badges={
                        <span className="inline-flex flex-wrap items-center gap-1">
                          <Badge variant="outline">
                            {role.isSystem ? "System" : "Custom"}
                          </Badge>
                          <Badge
                            variant={activeStateBadgeVariant(role.isActive)}
                          >
                            {role.isActive ? "Active" : "Inactive"}
                          </Badge>
                        </span>
                      }
                    />
                  );
                })}
              </DirectoryMobileList>

              <DirectoryDesktopOnly>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-3 font-medium">Role</th>
                        <th className="px-3 py-3 font-medium">Type</th>
                        <th className="px-3 py-3 font-medium">Permissions</th>
                        <th className="px-3 py-3 font-medium">Users</th>
                        <th className="px-3 py-3 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {roles.map((role) => (
                        <tr key={role.id} className="hover:bg-muted/30">
                          <td className="px-3 py-3">
                            <Link
                              href={`/administration/access/roles/${role.id}`}
                              className="font-medium text-primary hover:underline"
                            >
                              {role.name}
                            </Link>
                            <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                              {role.code}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <Badge variant="outline">
                              {role.isSystem ? "System" : "Custom"}
                            </Badge>
                          </td>
                          <td className="px-3 py-3 tabular-nums">
                            {role.permissionCount}
                          </td>
                          <td className="px-3 py-3 tabular-nums">
                            {role.userCount}
                          </td>
                          <td className="px-3 py-3">
                            <Badge
                              variant={activeStateBadgeVariant(role.isActive)}
                            >
                              {role.isActive ? "Active" : "Inactive"}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </DirectoryDesktopOnly>
            </>
          )}
        </section>
      )}
    </PageShell>
  );
}
