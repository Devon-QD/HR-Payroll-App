"use client";


import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldError, FieldHint, FieldLabel } from "@/src/components/ui/field";
import {
  completeOrganizationSetup,
  type OrganizationSetupState,
} from "@/src/modules/admin/actions/complete-organization-setup";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: OrganizationSetupState = { status: "idle", message: "" };

export function OrganizationSetupForm() {
  const [state, action, pending] = useKeepValuesFormAction(completeOrganizationSetup, initialState);

  return (
    <form onSubmit={action} className="flex flex-col gap-5" data-testid="organization-setup">
      {state.status === "error" && state.message ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
      <div>
        <FieldLabel htmlFor="org-name">Organisation name</FieldLabel>
        <Input
          id="org-name"
          name="name"
          required
          autoFocus
          maxLength={160}
          placeholder="e.g. Acme Holdings Limited"
          className="mt-2"
          aria-invalid={Boolean(state.errors?.name) || undefined}
        />
        {state.errors?.name ? <FieldError>{state.errors.name}</FieldError> : null}
      </div>
      <div>
        <FieldLabel htmlFor="org-short-name">Short name (optional)</FieldLabel>
        <Input
          id="org-short-name"
          name="shortName"
          maxLength={40}
          placeholder="e.g. Acme"
          className="mt-2"
          aria-invalid={Boolean(state.errors?.shortName) || undefined}
        />
        <FieldHint>Shown in the sidebar where space is tight.</FieldHint>
        {state.errors?.shortName ? <FieldError>{state.errors.shortName}</FieldError> : null}
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save and continue"}
      </Button>
    </form>
  );
}
