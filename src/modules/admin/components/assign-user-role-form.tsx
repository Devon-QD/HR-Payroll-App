"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  assignUserRole,
  type RoleAssignmentState,
} from "@/src/modules/admin/actions/manage-user-role";
import { RoleExplanationView } from "@/src/modules/admin/components/role-explanation-view";
import {
  roleExplanation,
  sortRolesForPeople,
} from "@/src/modules/admin/lib/role-explanations";
import type { AssignableRole } from "@/src/modules/admin/data/get-user-access";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

type AssignUserRoleFormProps = {
  userId: string;
  roles: AssignableRole[];
  /** Role IDs that already have an active or pending assignment. */
  assignedRoleIds?: string[];
};

const initialAssignmentState: RoleAssignmentState = {
  status: "idle",
  message: "",
};

function dateValue(value: Date | null | undefined): string {
  return value ? value.toISOString().slice(0, 10) : "";
}

function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null;
  }

  return <p className="mt-1 text-xs text-destructive">{message}</p>;
}

export function AssignUserRoleForm({
  userId,
  roles,
  assignedRoleIds = [],
}: AssignUserRoleFormProps) {
  const router = useRouter();
  const [roleId, setRoleId] = useState("");
  const [useEffectiveDates, setUseEffectiveDates] = useState(false);
  const [assignmentState, assignmentAction, assignmentPending] = useKeepValuesFormAction(
    assignUserRole,
    initialAssignmentState, { resetOnSuccess: true },
  );

  const assigned = new Set(assignedRoleIds);
  const availableRoles = sortRolesForPeople(
    roles.filter((role) => !assigned.has(role.id)),
  );
  const chosen = availableRoles.find((role) => role.id === roleId);
  const explanation = chosen ? roleExplanation(chosen.code) : null;

  useEffect(() => {
    if (assignmentState.status === "success") {
      toast.success(assignmentState.message);
      setRoleId("");
      setUseEffectiveDates(false);
      router.refresh();
    }

    if (assignmentState.status === "error") {
      toast.error(assignmentState.message);
    }
  }, [assignmentState, router]);

  return (
    <form onSubmit={assignmentAction} id="assign-role" className="relative z-10">
      <input type="hidden" name="userId" value={userId} />
      <input
        type="hidden"
        name="useEffectiveDates"
        value={useEffectiveDates ? "true" : "false"}
      />

      <section>
        <h2 className="mb-4 text-[0.9375rem] font-semibold text-heading">
          Assign a role
        </h2>

        <p className="mb-4 text-sm text-muted-foreground">
          Everyone starts with the Employee role. Choose a role to see what it
          allows before you give it.
        </p>

        {roles.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            There are no roles to give yet. Create one under Users and Roles
            first.
          </p>
        ) : availableRoles.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            This user already has every active role assigned.
          </p>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            <div className="md:col-span-2">
              <label htmlFor="roleId" className="text-sm font-medium">
                Role
              </label>
              <select
                id="roleId"
                name="roleId"
                value={roleId}
                onChange={(event) => setRoleId(event.target.value)}
                required
                className="mt-2 flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <option value="">Select a role</option>
                {availableRoles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                    {role.isSystem ? "" : " (your own role)"}
                  </option>
                ))}
              </select>
              <FieldError message={assignmentState.errors?.roleId} />
              {chosen ? (
                <div aria-live="polite" className="mt-4 border-l-2 border-primary/40 pl-4">
                  <p className="text-sm font-medium">
                    {explanation?.summary ?? chosen.description ?? "No explanation has been written for this role."}
                  </p>
                  {explanation ? (
                    <RoleExplanationView explanation={explanation} className="mt-3" />
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="md:col-span-2">
              <label className="flex cursor-pointer items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={useEffectiveDates}
                  onChange={(event) =>
                    setUseEffectiveDates(event.target.checked)
                  }
                  className="mt-0.5 size-4 shrink-0 rounded border border-input accent-primary"
                />
                <span>
                  <span className="font-medium">Set effective dates</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Leave off to start the role immediately with no end date.
                    Turn on only when you need a delayed start or an expiry.
                  </span>
                </span>
              </label>
            </div>

            <div>
              <label
                htmlFor="effectiveFrom"
                className={`text-sm font-medium ${useEffectiveDates ? "" : "text-muted-foreground"}`}
              >
                Effective from
              </label>
              <Input
                id="effectiveFrom"
                name="effectiveFrom"
                type="date"
                defaultValue={dateValue(new Date())}
                disabled={!useEffectiveDates}
                required={useEffectiveDates}
                className="mt-2"
              />
              <FieldError message={assignmentState.errors?.effectiveFrom} />
            </div>

            <div>
              <label
                htmlFor="effectiveUntil"
                className={`text-sm font-medium ${useEffectiveDates ? "" : "text-muted-foreground"}`}
              >
                Effective until
              </label>
              <Input
                id="effectiveUntil"
                name="effectiveUntil"
                type="date"
                disabled={!useEffectiveDates}
                className="mt-2"
              />
              <FieldError message={assignmentState.errors?.effectiveUntil} />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="reason" className="text-sm font-medium">
                Assignment reason
              </label>
              <Textarea
                id="reason"
                name="reason"
                placeholder="Explain why this role is being assigned."
                className="mt-2 min-h-24"
              />
            </div>
          </div>
        )}

        {assignmentState.status !== "idle" && (
          <p
            className={
              assignmentState.status === "success"
                ? "mt-3 text-sm"
                : "mt-3 text-sm text-destructive"
            }
          >
            {assignmentState.message}
          </p>
        )}

        {availableRoles.length > 0 ? (
          <div className="mt-4 flex justify-end">
            <Button type="submit" disabled={assignmentPending}>
              <KeyRound />
              {assignmentPending ? "Assigning…" : "Assign role"}
            </Button>
          </div>
        ) : null}
      </section>
    </form>
  );
}
