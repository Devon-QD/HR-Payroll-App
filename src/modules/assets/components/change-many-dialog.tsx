"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PencilLine } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useSelectedIds } from "@/src/components/app/collection/selection";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { changeMany, loadChangeOptions, type ChangeManyState } from "@/src/modules/assets/actions/change-many";
import { planChanges, type ChangeChoice, type ChangeOptions } from "@/src/modules/assets/lib/change-many";

const INITIAL: ChangeManyState = { status: "idle" };
const selectClass = "mt-1 flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 max-md:h-11";

/** "Change details" for the list's bulk bar: a new place, department or condition for every ticked asset. */
export function BulkChangeButton() {
  const { ids, clear } = useSelectedIds();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)} disabled={ids.length === 0}>
        <PencilLine aria-hidden />
        Change details
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" data-testid="change-many-dialog">
          <DialogHeader>
            <DialogTitle>Change {ids.length === 1 ? "this asset" : `these ${ids.length} assets`}</DialogTitle>
            <DialogDescription>Choose only what should change. You see the result before anything is saved.</DialogDescription>
          </DialogHeader>
          {/* Mounted only while open, so each opening reads the assets afresh. */}
          {open ? (
            <Loader
              ids={ids}
              onClose={() => setOpen(false)}
              onDone={() => {
                setOpen(false);
                clear();
                router.refresh();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Loader({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => void }) {
  const [options, setOptions] = useState<ChangeOptions | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const key = ids.join(",");
  useEffect(() => {
    let live = true;
    loadChangeOptions(key.split(",").filter(Boolean)).then(
      (result) => {
        if (!live) return;
        if (result.ok) setOptions(result.options);
        else setProblem(result.message);
      },
      () => live && setProblem("The assets could not be loaded. Close this window and try again."),
    );
    return () => {
      live = false;
    };
  }, [key]);
  if (problem) return <p role="alert" className="text-sm text-destructive">{problem}</p>;
  if (!options) return <p className="text-sm text-muted-foreground" aria-live="polite">Loading…</p>;
  return <ChangeForm options={options} onClose={onClose} onDone={onDone} />;
}

function ChangeForm({ options, onClose, onDone }: { options: ChangeOptions; onClose: () => void; onDone: () => void }) {
  const [choice, setChoice] = useState<ChangeChoice>({ locationId: "", departmentId: "", condition: "" });
  const [state, formAction, pending] = useKeepValuesFormAction(async (previous: ChangeManyState, formData: FormData) => {
    const result = await changeMany(previous, formData);
    if (result.status === "success") {
      toast.success(result.message ?? "Saved.");
      onDone();
    }
    return result;
  }, INITIAL);
  const plans = planChanges(options.assets, choice, options);
  const changing = plans.filter((plan) => plan.changes.length > 0);
  const kept = plans.filter((plan) => plan.keepsPlace);
  const chosen = Boolean(choice.locationId || choice.departmentId || choice.condition);
  const fields = [
    { key: "locationId", label: "Place", choices: options.places },
    { key: "departmentId", label: "Department", choices: options.departments },
    { key: "condition", label: "Condition", choices: options.conditions },
  ] as const;
  return (
    <form onSubmit={formAction} className="min-w-0 space-y-4">
      {options.assets.map((asset) => (
        <input key={asset.id} type="hidden" name="asset" value={`${asset.id}@${asset.updatedAt}`} />
      ))}
      {options.skipped > 0 ? (
        <p className="text-sm text-muted-foreground">
          {options.skipped} left out: no longer used, or you can&apos;t change {options.skipped === 1 ? "it" : "them"}.
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-3">
        {fields.map((field) => (
          <label key={field.key} className="block text-sm font-medium">
            {field.label}
            <select name={field.key} value={choice[field.key]} onChange={(event) => setChoice({ ...choice, [field.key]: event.target.value })} className={selectClass}>
              <option value="">Leave as it is</option>
              {field.choices.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="rounded-md bg-muted px-3 py-2.5 text-sm" aria-live="polite" data-testid="change-many-summary">
        {!chosen ? (
          "Choose something to change."
        ) : (
          <>
            <p className="font-medium">{changing.length === 0 ? "Nothing would change." : `${changing.length} ${changing.length === 1 ? "asset changes" : "assets change"}.`}</p>
            {kept.length > 0 ? (
              <p className="text-muted-foreground">
                {kept.length} {kept.length === 1 ? "keeps its place because someone has it" : "keep their place because someone has them"}. Take {kept.length === 1 ? "it" : "them"} back first to move {kept.length === 1 ? "it" : "them"}.
              </p>
            ) : null}
          </>
        )}
      </div>
      {chosen && (changing.length > 0 || kept.length > 0) ? (
        <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-md border border-border px-3 text-sm">
          {plans
            .filter((plan) => plan.changes.length > 0 || plan.keepsPlace)
            .map((plan) => (
              <li key={plan.id} className="py-2">
                <p className="font-medium">{plan.label}</p>
                {plan.changes.map((change) => (
                  <p key={change.what} className="text-muted-foreground">
                    {change.what}: {change.from} → {change.to}
                  </p>
                ))}
                {plan.keepsPlace ? <p className="text-muted-foreground">Keeps its place: with {plan.keepsPlace}</p> : null}
              </li>
            ))}
        </ul>
      ) : null}
      {state.status === "error" ? <p role="alert" className="text-sm text-destructive">{state.message}</p> : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={changing.length === 0 || pending}>
          {pending ? "Saving…" : changing.length > 0 ? `Change ${changing.length} ${changing.length === 1 ? "asset" : "assets"}` : "Change"}
        </Button>
      </DialogFooter>
    </form>
  );
}
