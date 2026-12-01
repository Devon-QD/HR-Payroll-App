import Link from "next/link";
import { Plus, ShieldCheck, UserRound } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import {
  HubAttentionStrip,
  HubEmptyState,
} from "@/src/components/layout/hub-ui";
import { DataTable } from "@/src/components/app/collection";
import {
  parseSortOrder,
  sortRows,
  type ListUrlState,
} from "@/src/lib/collection-url";
import {
  activeStateBadgeVariant,
  recordStatusBadgeVariant,
} from "@/src/config/ui-colors";
import { formatDisplayDateTime } from "@/src/lib/format";
import type {
  AccessRoleListItem,
  AccessUserListItem,
} from "@/src/modules/admin/data/get-access-administration";

export type AccessDirectoryTab = "users" | "roles";
export type AccessUserFilter = "no-roles" | "inactive";

type AccessDirectoryProps = {
  users: AccessUserListItem[];
  roles: AccessRoleListItem[];
  tab: AccessDirectoryTab;
  userFilter: AccessUserFilter | null;
  /** Column sort from the URL (rows are sorted in memory). */
  sort?: { field?: string; order?: string };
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
          ? "border-warning/40 bg-warning/15 font-medium text-warning-foreground"
          : "border-warning/40 bg-background/60 text-warning-foreground hover:bg-warning/10",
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

const USER_SORT: Record<string, (user: AccessUserListItem) => string | null> = {
  name: (user) => `${user.firstName} ${user.lastName}`,
  email: (user) => user.email,
  status: (user) => user.status,
  lastLogin: (user) =>
    user.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : null,
};

const ROLE_SORT: Record<string, (role: AccessRoleListItem) => string | number> = {
  name: (role) => role.name,
  type: (role) => (role.isSystem ? "System" : "Custom"),
  permissions: (role) => role.permissionCount,
  users: (role) => role.userCount,
  status: (role) => (role.isActive ? "Active" : "Inactive"),
};

export function AccessDirectory({
  users,
  roles,
  tab,
  userFilter,
  sort,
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
  const sortOrder = parseSortOrder(sort?.order);
  const userSortField =
    showUsers && sort?.field && sort.field in USER_SORT ? sort.field : undefined;
  const roleSortField =
    !showUsers && sort?.field && sort.field in ROLE_SORT ? sort.field : undefined;
  const sortedUsers = userSortField
    ? sortRows(filteredUsers, USER_SORT[userSortField], sortOrder)
    : filteredUsers;
  const sortedRoles = roleSortField
    ? sortRows(roles, ROLE_SORT[roleSortField], sortOrder)
    : roles;
  const activeSort = userSortField ?? roleSortField;
  const listUrl: ListUrlState = {
    basePath: "/administration/access",
    params: {
      tab: tab === "users" ? undefined : tab,
      filter: showUsers ? (userFilter ?? undefined) : undefined,
      sort: activeSort,
      order: activeSort ? sortOrder : undefined,
    },
  };

  return (
    <SettingsSectionChrome
        title="Users and Roles"
        description="Manage platform accounts and security role assignments."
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
    >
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

          <DataTable
            caption="Users"
            rows={sortedUsers}
            getRowId={(user) => user.id}
            rowHref={(user) => `/administration/access/users/${user.id}`}
            rowLabel={(user) => `Open ${user.firstName} ${user.lastName}`}
            url={listUrl}
            sort={{ field: userSortField, order: sortOrder }}
            minWidthClassName="md:min-w-[720px]"
            empty={
              <HubEmptyState
                message={
                  userFilter
                    ? "No accounts match this filter."
                    : "No user accounts configured."
                }
              />
            }
            columns={[
              {
                id: "user",
                header: "User",
                sortKey: "name",
                cell: (user) => (
                  <span className="font-medium text-primary">
                    {user.firstName} {user.lastName}
                  </span>
                ),
              },
              {
                id: "email",
                header: "Email",
                sortKey: "email",
                card: "subtitle",
                cell: (user) => user.email,
              },
              {
                id: "roles",
                header: "Roles",
                cell: (user) => <UserRoleBadges user={user} />,
              },
              {
                id: "status",
                header: "Status",
                sortKey: "status",
                card: "badges",
                cell: (user) => <UserStatusBadge user={user} />,
              },
              {
                id: "lastLogin",
                header: "Last login",
                sortKey: "lastLogin",
                defaultOrder: "desc",
                cellClassName: "text-xs text-muted-foreground",
                cell: (user) =>
                  user.lastLoginAt
                    ? formatDisplayDateTime(user.lastLoginAt)
                    : "Never",
              },
            ]}
          />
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

          <DataTable
            caption="Roles"
            rows={sortedRoles}
            getRowId={(role) => role.id}
            rowHref={(role) => `/administration/access/roles/${role.id}`}
            rowLabel={(role) => `Open role ${role.name}`}
            url={listUrl}
            sort={{ field: roleSortField, order: sortOrder }}
            minWidthClassName="md:min-w-[720px]"
            empty={<HubEmptyState message="No roles configured." />}
            columns={[
              {
                id: "role",
                header: "Role",
                sortKey: "name",
                cell: (role) => (
                  <>
                    <span className="font-medium text-primary">{role.name}</span>
                    <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                      {role.code}
                    </p>
                  </>
                ),
              },
              {
                id: "type",
                header: "Type",
                sortKey: "type",
                card: "badges",
                cell: (role) => (
                  <Badge variant="outline">
                    {role.isSystem ? "System" : "Custom"}
                  </Badge>
                ),
              },
              {
                id: "permissions",
                header: "Permissions",
                sortKey: "permissions",
                defaultOrder: "desc",
                cellClassName: "tabular-nums",
                cell: (role) => role.permissionCount,
              },
              {
                id: "users",
                header: "Users",
                sortKey: "users",
                defaultOrder: "desc",
                cellClassName: "tabular-nums",
                cell: (role) => role.userCount,
              },
              {
                id: "status",
                header: "Status",
                sortKey: "status",
                card: "badges",
                cell: (role) => (
                  <Badge variant={activeStateBadgeVariant(role.isActive)}>
                    {role.isActive ? "Active" : "Inactive"}
                  </Badge>
                ),
              },
            ]}
          />
        </section>
      )}
    </SettingsSectionChrome>
  );
}
