"use client";

import { useState } from "react";
import { Ban, Copy, KeyRound } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createApiKeyAction, revokeApiKeyAction, type ApiKeyState } from "@/src/modules/registry/actions/registry-integration-actions";
import { CONTROL, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const IDLE: ApiKeyState = { status: "idle", message: "" };

export function CreateApiKeyForm({ scopes }: { scopes: { value: string; label: string }[] }) {
  const [state, action, pending] = useToastAction(createApiKeyAction, IDLE);
  return (
    <div className="space-y-4">
      <form onSubmit={submitKeepingValues(action)} className="space-y-3" data-testid="create-api-key">
        <label className={LABEL}>
          Name
          <Input name="name" required maxLength={80} placeholder="e.g. EdgeProjects" className={CONTROL} />
          <span className={HINT}>The system that will use the key, so you know which to revoke.</span>
        </label>
        <fieldset className="space-y-1.5 text-sm">
          <legend className="mb-1 font-medium">It may</legend>
          {scopes.map((scope) => (
            <label key={scope.value} className="flex items-center gap-2">
              <input type="checkbox" name="scope" value={scope.value} defaultChecked={scope.value === "READ"} />
              {scope.label}
            </label>
          ))}
        </fieldset>
        <Button type="submit" disabled={pending}>
          <KeyRound />
          {pending ? "Creating…" : "Create key"}
        </Button>
      </form>
      {state.status === "success" && state.token ? (
        <div className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm" data-testid="new-api-key">
          <p className="font-medium">Key for {state.name}. Copy it now: it is not stored and will not be shown again.</p>
          <code className="block break-all rounded bg-background px-2 py-1.5 font-mono text-xs" data-testid="new-api-key-value">
            {state.token}
          </code>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              void navigator.clipboard
                .writeText(state.token!)
                .then(() => toast.success("Key copied."))
                .catch(() => toast.error("Copy failed: select the key and copy it by hand."));
            }}
          >
            <Copy />
            Copy key
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function RevokeApiKeyForm({ id, name }: { id: string; name: string }) {
  const [sure, setSure] = useState(false);
  const [, action, pending] = useToastAction(revokeApiKeyAction, IDLE);
  if (!sure) {
    return (
      <Button type="button" size="sm" variant="outline" onClick={() => setSure(true)}>
        <Ban />
        Revoke
      </Button>
    );
  }
  return (
    <form onSubmit={submitKeepingValues(action)} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="sm" variant="destructive" disabled={pending} aria-label={`Revoke the key ${name}`}>
        {pending ? "Revoking…" : "Revoke this key"}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setSure(false)}>
        Cancel
      </Button>
    </form>
  );
}
