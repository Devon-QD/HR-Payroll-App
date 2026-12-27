"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ShieldAlert, UserPlus } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  approveRoleCatalogueMigration,
  retireLegacyRole,
  type RoleMigrationActionState,
} from "@/src/modules/admin/actions/role-catalogue-migration";
import type {
  RoleMigrationData,
  RoleMigrationRetirementRow,
  RoleMigrationUserRow,
} from "@/src/modules/admin/data/get-role-migration";
import { detectSeparationOfDutiesConflict } from "@/src/modules/admin/lib/role-catalogue-migration";
import { accountRoleLabel } from "@/src/components/layout/account-role";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: RoleMigrationActionState = { status: "idle", message: "" };

const SELECT_CLASS =
  "flex h-8 w-full rounded-md border border-input bg-background px-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

function ActionFeedback({ state }: { state: RoleMigrationActionState }) {
  if (state.status !== "error") {
    return null;
  }
  return (
    <div
      role="alert"
      className="space-y-1 border-y border-destructive/40 bg-destructive/5 py-3 text-sm text-destructive"
    >
      <p className="font-medium">{state.message}</p>
      {state.details?.length ? (
        <ul className="list-disc space-y-1 pl-5">
          {state.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

type Selection = Record<string, Set<string>>;

function initialSelection(users: RoleMigrationUserRow[]): Selection {
  return Object.fromEntries(
    users.map((user) => [
      user.userId,
      new Set(user.proposed.map((item) => item.code)),
    ]),
  );
}

export function RoleMigrationReview({ data }: { data: RoleMigrationData }) {
  const router = useRouter();
  const [state, action, pending] = useKeepValuesFormAction(
    approveRoleCatalogueMigration,
    initialState, { resetOnSuccess: true },
  );
  const [showAll, setShowAll] = useState(false);
  const [selected, setSelected] = useState<Selection>(() =>
    initialSelection(data.users),
  );
  const [extra, setExtra] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [state, router]);

  const nameByCode = useMemo(
    () => new Map(data.catalogueRoles.map((role) => [role.code, role.name])),
    [data.catalogueRoles],
  );

  const assignableExtra = data.catalogueRoles.filter(
    (role) =>
      role.code !== "SUPER_ADMINISTRATOR" ||
      data.superAdministratorDeniedReason === null,
  );

  const visibleUsers = data.users.filter(
    (user) =>
      showAll ||
      user.proposed.length > 0 ||
      (extra[user.userId]?.length ?? 0) > 0 ||
      user.currentRoles.some((role) => role.code !== "EMPLOYEE"),
  );

  const liveConflicts = data.users
    .map((user) => {
      const ticked = [...(selected[user.userId] ?? [])];
      if (ticked.length === 0) {
        return null;
      }
      const conflict = detectSeparationOfDutiesConflict([
        ...user.currentRoles.map((role) => role.code),
        ...ticked,
      ]);
      return conflict ? { user, conflict } : null;
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  const tickedCount = Object.values(selected).reduce(
    (sum, codes) => sum + codes.size,
    0,
  );

  function toggle(userId: string, code: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current[userId] ?? []);
      if (checked) {
        next.add(code);
      } else {
        next.delete(code);
      }
      return { ...current, [userId]: next };
    });
  }

  function addExtra(userId: string, code: string) {
    if (!code) {
      return;
    }
    setExtra((current) => ({
      ...current,
      [userId]: [...new Set([...(current[userId] ?? []), code])],
    }));
    toggle(userId, code, true);
  }

  return (
    <div className="space-y-8">
      {data.missingCatalogueRoles.length > 0 ? (
        <p
          role="status"
          className="border-y border-warning/40 bg-warning/10 py-3 text-sm"
        >
          Not set up in this organisation yet:{" "}
          {data.missingCatalogueRoles.join(", ")}. Apply the latest migration
          (or run <code>npm run seed:access</code>) first.
        </p>
      ) : null}

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold tracking-wide uppercase">
              1. Review and approve new roles
            </h2>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
              Proposed from each person&apos;s current roles. Approving{" "}
              <strong>adds</strong> the ticked roles (reason “Role catalogue
              migration”, audited). Current roles are not changed or removed.
              Roles without a mapping — such as custom roles — are left as
              they are.
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={showAll}
              onChange={(event) => setShowAll(event.target.checked)}
            />
            Show employee-only users
          </label>
        </div>

        <form onSubmit={action} className="space-y-4">
          <div className="overflow-x-auto border-y border-border">
            <table className="phone-cards w-full min-w-[56rem] text-sm">
              <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">User</th>
                  <th className="px-3 py-2 font-medium">Current roles</th>
                  <th className="px-3 py-2 font-medium">Roles to add</th>
                  <th className="px-3 py-2 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody>
                {visibleUsers.map((user) => {
                  const ticked = selected[user.userId] ?? new Set<string>();
                  const candidates = [
                    ...user.proposed.map((item) => ({
                      code: item.code,
                      name: item.name,
                      because: item.because,
                    })),
                    ...(extra[user.userId] ?? [])
                      .filter(
                        (code) =>
                          !user.proposed.some((item) => item.code === code),
                      )
                      .map((code) => ({
                        code,
                        name: nameByCode.get(code) ?? code,
                        because: [] as string[],
                      })),
                  ];
                  const held = new Set(
                    user.currentRoles.map((role) => role.code),
                  );
                  const conflict = liveConflicts.find(
                    (item) => item.user.userId === user.userId,
                  );

                  return (
                    <tr
                      key={user.userId}
                      className="border-t border-border align-top"
                    >
                      <td className="px-3 py-3">
                        <div className="font-medium">{user.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {user.email}
                        </div>
                      </td>
                      <td data-label="Current roles" className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          {user.currentRoles.length === 0 ? (
                            <span className="text-muted-foreground">None</span>
                          ) : (
                            user.currentRoles.map((role) => (
                              <Badge
                                key={role.code}
                                variant={
                                  user.untouched.includes(role.code)
                                    ? "outline"
                                    : "secondary"
                                }
                                title={`${role.code} · ${role.source}`}
                              >
                                {role.name}
                              </Badge>
                            ))
                          )}
                        </div>
                      </td>
                      <td data-label="Roles to add" className="px-3 py-3">
                        <div className="space-y-1.5">
                          {candidates.map((candidate) => (
                            <label
                              key={candidate.code}
                              className="flex items-start gap-2"
                            >
                              <input
                                type="checkbox"
                                name="assign"
                                value={`${user.userId}::${candidate.code}`}
                                className="mt-0.5 size-4 accent-primary"
                                checked={ticked.has(candidate.code)}
                                onChange={(event) =>
                                  toggle(
                                    user.userId,
                                    candidate.code,
                                    event.target.checked,
                                  )
                                }
                              />
                              <span>
                                {candidate.name}
                                {candidate.because.length > 0 ? (
                                  <span className="text-xs text-muted-foreground">
                                    {" "}
                                    (from {candidate.because.join(", ")})
                                  </span>
                                ) : null}
                              </span>
                            </label>
                          ))}
                          {user.alreadyHeld.length > 0 ? (
                            <p className="text-xs text-muted-foreground">
                              Already holds:{" "}
                              {user.alreadyHeld
                                .map((code) => nameByCode.get(code) ?? code)
                                .join(", ")}
                            </p>
                          ) : null}
                          <select
                            aria-label={`Add another role for ${user.name}`}
                            className={SELECT_CLASS}
                            value=""
                            onChange={(event) =>
                              addExtra(user.userId, event.target.value)
                            }
                          >
                            <option value="">Add another role…</option>
                            {assignableExtra
                              .filter(
                                (role) =>
                                  !held.has(role.code) &&
                                  !candidates.some(
                                    (candidate) => candidate.code === role.code,
                                  ),
                              )
                              .map((role) => (
                                <option key={role.code} value={role.code}>
                                  {role.name}
                                </option>
                              ))}
                          </select>
                        </div>
                      </td>
                      <td data-label="Notes" className="px-3 py-3 text-xs">
                        <div className="max-w-sm space-y-1.5">
                          {user.notes.map((note) => (
                            <p key={note.legacyCode}>
                              <span className="font-medium">
                                {note.legacyCode}:
                              </span>{" "}
                              {note.note}
                            </p>
                          ))}
                          {user.untouched.length > 0 ? (
                            <p className="text-muted-foreground">
                              Left untouched: {user.untouched.join(", ")}
                            </p>
                          ) : null}
                          {conflict ? (
                            <p className="flex gap-1 text-warning-ink">
                              <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
                              {conflict.conflict.message}
                            </p>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {data.superAdministratorInUse ? (
            <p className="text-xs text-muted-foreground">
              Super Administrator:{" "}
              {data.superAdministratorDeniedReason === null
                ? data.activeSuperAdministratorCount === 0
                  ? "none assigned yet — as a system administrator you may assign the first one (choose “Add another role…”). Recommended: exactly one person."
                  : `${data.activeSuperAdministratorCount} active. You may assign another.`
                : data.superAdministratorDeniedReason}
            </p>
          ) : null}

          {liveConflicts.length > 0 ? (
            <label className="flex items-start gap-2 border-y border-warning/40 bg-warning/10 py-3 text-sm">
              <input
                type="checkbox"
                name="acknowledgeSod"
                className="mt-0.5 size-4 accent-primary"
              />
              <span>
                I understand that {liveConflicts.length} person(s) would both
                prepare and approve payroll, and approve anyway (recorded in
                the audit log).
              </span>
            </label>
          ) : null}

          <ActionFeedback state={state} />

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending || tickedCount === 0}>
              <UserPlus />
              {pending
                ? "Adding…"
                : `Approve and add ${tickedCount} role assignment(s)`}
            </Button>
            <span className="text-xs text-muted-foreground">
              Needs a two-step verification within the last 15 minutes.
            </span>
          </div>
        </form>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold tracking-wide uppercase">
            2. Switch off old roles (separate approval)
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Retiring marks the role inactive so it stops granting access. The
            role, its grants and every assignment stay in the database for
            history. Only possible once no active person depends on it alone.
          </p>
        </div>
        <div className="overflow-x-auto border-y border-border">
          <table className="phone-cards w-full min-w-[48rem] text-sm">
            <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Legacy role</th>
                <th className="px-3 py-2 font-medium">Replaced by</th>
                <th className="px-3 py-2 font-medium">Impact</th>
                <th className="px-3 py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {data.retirement.map((row) => (
                <RetirementRow
                  key={row.roleId}
                  row={row}
                  nameByCode={nameByCode}
                />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function RetirementRow({
  row,
  nameByCode,
}: {
  row: RoleMigrationRetirementRow;
  nameByCode: Map<string, string>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useKeepValuesFormAction(
    retireLegacyRole,
    initialState, { resetOnSuccess: true },
  );

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [state, router]);

  return (
    <tr className="border-t border-border align-top">
      <td className="px-3 py-3">
        <div className="font-medium">{row.roleName}</div>
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {row.legacyCode}
          <Badge variant={row.isActive ? "secondary" : "outline"}>
            {row.isActive ? "Active" : "Retired"}
          </Badge>
        </div>
      </td>
      <td data-label="Replaced by" className="px-3 py-3 text-xs">
        {row.replacements.length > 0
          ? row.replacements.map((code) => nameByCode.get(code) ?? accountRoleLabel(code)).join(" + ")
          : "Nothing"}
      </td>
      <td data-label="Impact" className="px-3 py-3 text-xs">
        <div className="max-w-md space-y-1">
          <p>{row.holders.length} active holder(s).</p>
          {row.dependentUserNames.length > 0 ? (
            <p className="text-destructive">
              Depend on it alone: {row.dependentUserNames.join(", ")}
            </p>
          ) : null}
          {row.positionSourcedUserNames.length > 0 ? (
            <p className="text-muted-foreground">
              From a position link: {row.positionSourcedUserNames.join(", ")}
            </p>
          ) : null}
          {row.isActive
            ? row.blockers.map((blocker) => (
                <p key={blocker} className="text-warning-ink">
                  {blocker}
                </p>
              ))
            : null}
        </div>
      </td>
      <td data-label="" className="px-3 py-3">
        {row.isActive && row.canRetire ? (
          open ? (
            <form onSubmit={action} className="w-72 space-y-2">
              <input type="hidden" name="roleCode" value={row.legacyCode} />
              <label className="block text-xs font-medium">
                Type {row.legacyCode} to confirm
                <Input
                  name="confirmCode"
                  autoComplete="off"
                  required
                  className="mt-1"
                />
              </label>
              <label className="block text-xs font-medium">
                Reason
                <Textarea
                  name="reason"
                  rows={2}
                  required
                  minLength={10}
                  className="mt-1"
                />
              </label>
              <ActionFeedback state={state} />
              <div className="flex gap-2">
                <Button
                  type="submit"
                  size="sm"
                  variant="destructive"
                  disabled={pending}
                >
                  {pending ? "Retiring…" : "Retire role"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setOpen(true)}
            >
              <Archive />
              Retire…
            </Button>
          )
        ) : null}
      </td>
    </tr>
  );
}
