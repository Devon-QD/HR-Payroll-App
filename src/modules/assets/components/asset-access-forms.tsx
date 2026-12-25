"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createAssetAccessGrant,
  revokeAssetAccessGrant,
  type AssetGrantFormState,
} from "@/src/modules/assets/actions/manage-asset-grants";
import { ASSET_CATEGORIES, labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import type { AssetGrantOptions } from "@/src/modules/assets/data/get-asset-grants";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { UnsavedFormGuard } from "@/src/components/layout/form-save-bar";

const initialState: AssetGrantFormState = { status: "idle", message: "" };

function useActionToast(state: AssetGrantFormState) {
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success" && state.message) toast.success(state.message);
  }, [state]);
}

const selectClass =
  "mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm";

export function GiveAssetAccessForm({
  options,
  actions,
}: {
  options: AssetGrantOptions;
  /** Enforced actions with what each one opens. */
  actions: Array<{ code: string; description: string }>;
}) {
  const [state, formAction, pending] = useKeepValuesFormAction(createAssetAccessGrant, initialState, { resetOnSuccess: true });
  const [subjectKind, setSubjectKind] = useState<"user" | "role" | "group">("user");
  const [organisationWide, setOrganisationWide] = useState(false);
  useActionToast(state);

  return (
    <form onSubmit={formAction} className="grid gap-4" data-testid="asset-access-form">
        <UnsavedFormGuard state={state} />
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <label className="text-xs text-muted-foreground">
          Give access to
          <select
            name="subjectKind"
            className={selectClass}
            value={subjectKind}
            onChange={(event) =>
              setSubjectKind(
                event.target.value === "role" ? "role" : event.target.value === "group" ? "group" : "user",
              )
            }
          >
            <option value="user">A person</option>
            <option value="role">Everyone in a role</option>
            {options.groups.length > 0 ? (
              <option value="group">Members of a group</option>
            ) : null}
          </select>
        </label>
        {subjectKind === "user" ? (
          <label className="text-xs text-muted-foreground">
            Person
            <select name="userId" required className={selectClass} defaultValue="">
              <option value="" disabled>
                Choose a person
              </option>
              {options.users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.label}
                </option>
              ))}
            </select>
          </label>
        ) : subjectKind === "group" ? (
          <label className="text-xs text-muted-foreground">
            Management group
            <select name="memberGroupId" required className={selectClass} defaultValue="">
              <option value="" disabled>
                Choose a group
              </option>
              {options.groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="text-xs text-muted-foreground">
            Role
            <select name="roleId" required className={selectClass} defaultValue="">
              <option value="" disabled>
                Choose a role
              </option>
              {options.roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-xs text-muted-foreground">They may</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {actions.map((action) => (
            <label key={action.code} className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="actions" value={action.code} className="mt-0.5 size-4" />
              <span>{action.description}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-xs text-muted-foreground">On</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="organisationWide"
            className="size-4"
            checked={organisationWide}
            onChange={(event) => setOrganisationWide(event.target.checked)}
          />
          Every asset in the organisation
        </label>
        {organisationWide ? null : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {options.groups.length > 0 ? (
              <div className="grid content-start gap-1.5">
                <span className="text-xs text-muted-foreground">
                  Assets managed by (none ticked = any group)
                </span>
                {options.groups.map((group) => (
                  <label key={group.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="managementGroupIds" value={group.id} className="size-4" />
                    {group.label}
                  </label>
                ))}
              </div>
            ) : null}
            <div className="grid content-start gap-1.5">
              <span className="text-xs text-muted-foreground">
                Categories (none ticked = any category)
              </span>
              {ASSET_CATEGORIES.map((category) => (
                <label key={category} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="categoryCodes" value={category} className="size-4" />
                  {labelAssetEnum(category)}
                </label>
              ))}
            </div>
            <div className="grid content-start gap-1.5">
              <span className="text-xs text-muted-foreground">
                Locations, with everything inside them (none ticked = any location)
              </span>
              <div className="max-h-48 overflow-y-auto rounded-md border border-border/70 p-2">
                {options.locations.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No locations set up.</p>
                ) : (
                  options.locations.map((location) => (
                    <label key={location.id} className="flex items-center gap-2 py-0.5 text-sm">
                      <input type="checkbox" name="locationIds" value={location.id} className="size-4" />
                      {location.label}
                    </label>
                  ))
                )}
              </div>
            </div>
            <div className="grid content-start gap-1.5">
              <span className="text-xs text-muted-foreground">
                Responsible departments, with their sub-departments (none ticked = any department)
              </span>
              <div className="max-h-48 overflow-y-auto rounded-md border border-border/70 p-2">
                {options.departments.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No departments set up.</p>
                ) : (
                  options.departments.map((department) => (
                    <label key={department.id} className="flex items-center gap-2 py-0.5 text-sm">
                      <input type="checkbox" name="departmentIds" value={department.id} className="size-4" />
                      {department.label}
                    </label>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs text-muted-foreground">
          From (optional)
          <Input type="date" name="effectiveFrom" className="mt-1" />
        </label>
        <label className="text-xs text-muted-foreground">
          Until (optional)
          <Input type="date" name="effectiveUntil" className="mt-1" />
        </label>
        <label className="text-xs text-muted-foreground">
          Reason
          <Input name="reason" placeholder="e.g. Furniture officer, HQ" className="mt-1" />
        </label>
      </div>

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Give access"}
        </Button>
      </div>
    </form>
  );
}

export function RevokeAssetAccessForm({ grantId }: { grantId: string }) {
  const [state, formAction, pending] = useKeepValuesFormAction(revokeAssetAccessGrant, initialState, { resetOnSuccess: true });
  useActionToast(state);
  return (
    <form onSubmit={formAction} className="flex items-center gap-2">
      <input type="hidden" name="grantId" value={grantId} />
      <Input
        name="reason"
        required
        minLength={3}
        placeholder="Reason"
        aria-label="Reason for revoking"
        className="h-8 w-36"
      />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {pending ? "Revoking…" : "Revoke"}
      </Button>
    </form>
  );
}
