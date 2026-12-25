"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  addMyCredential,
  type MyFileActionState,
} from "@/src/modules/hr/actions/my-employee-file";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const idle: MyFileActionState = { status: "idle", message: "" };

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium" htmlFor={id}>
        {label}
      </label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function AddCredentialDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [run, pending] = useToastAction<MyFileActionState>(
    async (previous, formData) => {
      const result = await addMyCredential(previous, formData);
      setErrors(result.fieldErrors ?? {});
      return result;
    },
    idle,
    () => {
      onClose();
      router.refresh();
    },
  );

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a credential or licence</DialogTitle>
          <DialogDescription>
            It goes straight onto your file, and HR can see it. You can delete what you add.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submitKeepingValues(run)} className="space-y-4" data-testid="my-credential-form">
          <Field id="my-cred-name" label="What it is" error={errors.name}>
            <Input id="my-cred-name" name="name" required maxLength={160} placeholder="e.g. Driver's permit" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="my-cred-issuer" label="Issued by (optional)">
              <Input id="my-cred-issuer" name="issuer" maxLength={160} />
            </Field>
            <Field id="my-cred-number" label="Number (optional)">
              <Input id="my-cred-number" name="referenceNumber" maxLength={80} />
            </Field>
            <Field id="my-cred-issued" label="Issue date (optional)">
              <Input id="my-cred-issued" name="issueDate" type="date" />
            </Field>
            <Field id="my-cred-expiry" label="Expiry date (optional)" error={errors.expiryDate}>
              <Input id="my-cred-expiry" name="expiryDate" type="date" />
            </Field>
          </div>
          <Field id="my-cred-file" label="Copy" error={errors.attachment}>
            <Input
              id="my-cred-file"
              name="attachment"
              type="file"
              required
              accept=".pdf,.doc,.docx,image/*"
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Adding…" : "Add to my file"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The employee's own ⋯ on My file: add a credential, or ask HR. */
export function MyFileActions() {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <OverflowMenu
        label="More file actions"
        testId="my-file-actions"
        items={[
          {
            key: "credential",
            label: "Add credential or licence",
            onSelect: () => setAdding(true),
          },
          { key: "ask", label: "Ask HR to update", href: "#ask-hr" },
        ]}
      />
      {adding ? <AddCredentialDialog onClose={() => setAdding(false)} /> : null}
    </>
  );
}
