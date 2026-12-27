"use client";

import { humanizeEnum } from "@/src/lib/format";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Save, ShieldOff, UserRound } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { recordStatusBadgeVariant } from "@/src/config/ui-colors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import {
  FieldError,
  FieldHint,
  FieldLabel,
} from "@/src/components/ui/field";
import {
  saveUserAccess,
  type UserAccessFormState,
} from "@/src/modules/admin/actions/save-user-access";
import {
  revokeUserRole,
  type RoleAssignmentState,
} from "@/src/modules/admin/actions/manage-user-role";
import { AssignUserRoleForm } from "@/src/modules/admin/components/assign-user-role-form";
import { ResetUserPasswordForm } from "@/src/modules/admin/components/reset-user-password-form";
import { UserSessionControls } from "@/src/modules/admin/components/user-session-controls";
import type {
  AssignableRole,
  LinkableEmployeeOption,
  UserAccessRecord,
} from "@/src/modules/admin/data/get-user-access";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

type UserAccessFormProps = {
  user: UserAccessRecord;
  roles: AssignableRole[];
  linkableEmployees: LinkableEmployeeOption[];
};

const initialUserState: UserAccessFormState = {
  status: "idle",
  message: "",
};

const initialAssignmentState: RoleAssignmentState = {
  status: "idle",
  message: "",
};

function dateValue(value: Date | null | undefined): string {
  return value ? value.toISOString().slice(0, 10) : "";
}

export function UserAccessForm({
  user,
  roles,
  linkableEmployees,
}: UserAccessFormProps) {
  const router = useRouter();
  const { user: actor } = useAuth();
  const [userState, userAction, userPending] = useKeepValuesFormAction(
    saveUserAccess,
    initialUserState,
  );

  const [revokeState, revokeAction, revokePending] = useKeepValuesFormAction(
    revokeUserRole,
    initialAssignmentState,
  );

  const activeAssignedRoleIds = user.assignments
    .filter(
      (assignment) =>
        assignment.status === "ACTIVE" || assignment.status === "PENDING",
    )
    .map((assignment) => assignment.roleId);

  const userDetailHref = `/administration/access/users/${user.id}`;

  useEffect(() => {
    if (userState.status === "success") {
      toast.success(userState.message);
      router.refresh();
    }

    if (userState.status === "error") {
      toast.error(userState.message);
    }

    if (userState.status === "conflict") {
      toast.warning(userState.message);
    }
  }, [userState, router]);

  useEffect(() => {
    if (revokeState.status === "success") {
      toast.success(revokeState.message);
      router.refresh();
    }

    if (revokeState.status === "error") {
      toast.error(revokeState.message);
    }
  }, [revokeState, router]);

  return (
    <SettingsSectionChrome
        title="Edit user access"
        description={`Account, status, and role assignments for ${user.firstName} ${user.lastName}.`}
        actions={
          <FormPageActions cancelHref={userDetailHref}>
            <Button
              type="submit"
              form="user-access-account-form"
              disabled={userPending}
            >
              <Save />
              {userPending ? "Saving…" : "Save account"}
            </Button>
            {/* Delete is last, in the ⋯ menu (v0.215.0). */}
            {user.employeeId ? null : (
              <RemoveRecordButton kind="user" id={user.id} name={`${user.firstName} ${user.lastName}`} iconOnly menuLabel="More for this sign-in" redirectTo="/administration/access" />
            )}
          </FormPageActions>
        }
      >


      <form
        id="user-access-account-form"
        onSubmit={userAction}
        className="flex flex-col gap-8"
      >
        <input type="hidden" name="id" value={user.id} />
        <input type="hidden" name="version" value={user.version} />

        <section>
          <div className="mb-4 flex items-center gap-2">
            <UserRound className="size-4 text-muted-foreground" />
            <h2 className="text-[0.9375rem] font-semibold text-heading">
              User account
            </h2>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <FieldLabel htmlFor="firstName">First name</FieldLabel>
              <Input
                id="firstName"
                name="firstName"
                defaultValue={user.firstName}
                className="mt-2"
              />
              {userState.errors?.firstName ? (
                <FieldError>{userState.errors.firstName}</FieldError>
              ) : null}
            </div>

            <div>
              <FieldLabel htmlFor="lastName">Last name</FieldLabel>
              <Input
                id="lastName"
                name="lastName"
                defaultValue={user.lastName}
                className="mt-2"
              />
              {userState.errors?.lastName ? (
                <FieldError>{userState.errors.lastName}</FieldError>
              ) : null}
            </div>

            <div>
              <FieldLabel htmlFor="email">Email address</FieldLabel>
              <Input
                id="email"
                name="email"
                type="email"
                defaultValue={user.email}
                className="mt-2"
              />
              {userState.errors?.email ? (
                <FieldError>{userState.errors.email}</FieldError>
              ) : null}
            </div>

            <div>
              <FieldLabel htmlFor="employeeId">Linked employee</FieldLabel>
              <select
                id="employeeId"
                name="employeeId"
                defaultValue={user.employeeId ?? ""}
                className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                <option value="">No employee link</option>
                {linkableEmployees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.lastName}, {employee.firstName} ·{" "}
                    {employee.employeeNumber}
                    {employee.positionTitle
                      ? ` · ${employee.positionTitle}`
                      : ""}
                  </option>
                ))}
              </select>
              <FieldHint>
                Required for leave approvals when this person is a supervisor.
              </FieldHint>
              {userState.errors?.employeeId ? (
                <FieldError>{userState.errors.employeeId}</FieldError>
              ) : null}
            </div>

            <div>
              <FieldLabel htmlFor="status">Account status</FieldLabel>
              <select
                id="status"
                name="status"
                defaultValue={user.status}
                className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                <option value="INVITED">Invited</option>
                <option value="ACTIVE">Active</option>
                <option value="LOCKED">Locked</option>
                <option value="SUSPENDED">Suspended</option>
                <option value="DISABLED">Disabled</option>
                <option value="ARCHIVED">Archived</option>
              </select>
              {userState.errors?.status ? (
                <FieldError>{userState.errors.status}</FieldError>
              ) : null}
            </div>

            <div className="flex items-start gap-3 md:col-span-2">
              <input
                id="isActive"
                name="isActive"
                type="checkbox"
                defaultChecked={user.isActive}
                className="mt-0.5 size-4"
              />
              <div>
                <FieldLabel htmlFor="isActive">Account is active</FieldLabel>
                <FieldHint>
                  Inactive accounts should not be permitted to sign in.
                </FieldHint>
              </div>
            </div>
          </div>

          {userState.status !== "idle" && (
            <p
              className={
                userState.status === "success"
                  ? "mt-3 text-sm"
                  : "mt-3 text-sm text-destructive"
              }
            >
              {userState.message}
            </p>
          )}
        </section>
      </form>

      <UserSessionControls
        userId={user.id}
        userName={`${user.firstName} ${user.lastName}`}
        isSelf={actor?.id === user.id}
        isInvited={user.status === "INVITED"}
      />

      <ResetUserPasswordForm
        userId={user.id}
        userName={`${user.firstName} ${user.lastName}`}
        isSelf={actor?.id === user.id}
      />

      <section>
        <div className="mb-4 flex items-center gap-2">
          <KeyRound className="size-4 text-muted-foreground" />
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            Role assignments
          </h2>
        </div>

        {user.assignments.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No role assignments exist for this user.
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
                  <th className="px-3 py-3 font-medium">Reason</th>
                  <th className="px-3 py-3 font-medium">Action</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-border">
                {user.assignments.map((assignment) => (
                  <tr key={assignment.id}>
                    <td className="px-3 py-3">
                      <p className="font-medium">{assignment.roleName}</p>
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
                        {humanizeEnum(assignment.status)}
                      </Badge>
                    </td>

                    <td data-label="Effective from" className="px-3 py-3 text-xs text-muted-foreground">
                      {dateValue(assignment.effectiveFrom)}
                    </td>

                    <td data-label="Effective until" className="px-3 py-3 text-xs text-muted-foreground">
                      {assignment.effectiveUntil
                        ? dateValue(assignment.effectiveUntil)
                        : "Open-ended"}
                    </td>

                    <td data-label="Reason" className="max-w-60 px-3 py-3 text-xs text-muted-foreground">
                      {assignment.reason ?? "—"}
                    </td>

                    <td data-label="Action" className="px-3 py-3">
                      {assignment.status === "ACTIVE" ||
                      assignment.status === "PENDING" ? (
                        <form onSubmit={revokeAction}>
                          <input
                            type="hidden"
                            name="assignmentId"
                            value={assignment.id}
                          />
                          <input type="hidden" name="userId" value={user.id} />
                          <input
                            type="hidden"
                            name="revocationReason"
                            value="Revoked through Access Administration."
                          />
                          <Button
                            type="submit"
                            variant="destructive"
                            size="sm"
                            disabled={revokePending}
                          >
                            <ShieldOff />
                            Revoke
                          </Button>
                        </form>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          No action
                        </span>
                      )}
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
        assignedRoleIds={activeAssignedRoleIds}
      />
    </SettingsSectionChrome>
  );
}
