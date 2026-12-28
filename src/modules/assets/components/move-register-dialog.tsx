"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { FolderInput } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useSelectedIds } from "@/src/components/app/collection/selection";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { loadMoveOptions, moveToRegister, type MoveRegisterState } from "@/src/modules/assets/actions/move-register";
import { moveSummary, type MoveOptions, type MoveScope } from "@/src/modules/assets/lib/move-register";

const INITIAL: MoveRegisterState = { status: "idle" };

/** One window for moving assets to another register: who looks after them, what moves, what will change. */
export function MoveRegisterDialog({
  open,
  onOpenChange,
  ids,
  onMoved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ids: string[];
  onMoved: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg" data-testid="move-register-dialog">
        <DialogHeader>
          <DialogTitle>Move to another register</DialogTitle>
          <DialogDescription>Choose who looks after {ids.length === 1 ? "this asset" : `these ${ids.length} assets`}.</DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so each opening reads the choices afresh. */}
        {open ? <MoveForm ids={ids} onClose={() => onOpenChange(false)} onMoved={onMoved} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function MoveForm({ ids, onClose, onMoved }: { ids: string[]; onClose: () => void; onMoved: () => void }) {
  const [options, setOptions] = useState<MoveOptions | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const key = ids.join(",");
  useEffect(() => {
    let live = true;
    loadMoveOptions(key.split(",").filter(Boolean)).then(
      (result) => {
        if (!live) return;
        if (result.ok) setOptions(result.options);
        else setProblem(result.message);
      },
      () => live && setProblem("The choices could not be loaded. Close this window and try again."),
    );
    return () => {
      live = false;
    };
  }, [key]);

  if (problem) return <p role="alert" className="text-sm text-destructive">{problem}</p>;
  if (!options) return <p className="text-sm text-muted-foreground" aria-live="polite">Loading…</p>;
  return <MoveChoices options={options} onClose={onClose} onMoved={onMoved} />;
}

function MoveChoices({ options, onClose, onMoved }: { options: MoveOptions; onClose: () => void; onMoved: () => void }) {
  const fieldId = useId();
  const targets = options.registers.filter((register) => register.id !== options.currentRegisterId);
  const [registerId, setRegisterId] = useState("");
  const [scope, setScope] = useState<MoveScope>(options.kinds ? "kind" : "only");
  const [categoryId, setCategoryId] = useState("");
  const [state, formAction, pending] = useKeepValuesFormAction(async (previous: MoveRegisterState, formData: FormData) => {
    const result = await moveToRegister(previous, formData);
    if (result.status === "success") {
      toast.success(result.message ?? "Moved.");
      onClose();
      onMoved();
    }
    return result;
  }, INITIAL);

  const register = targets.find((target) => target.id === registerId) ?? null;
  const count = options.assets.length;
  const kindNames = options.kinds?.map((kind) => kind.name).join(" and ");
  const kindTotal = options.kinds?.reduce((sum, kind) => sum + kind.assetCount, 0) ?? 0;
  const ready = Boolean(register) && (scope === "kind" || Boolean(categoryId));
  const now = new Set(options.assets.map((asset) => asset.registerName ?? "Not in a register"));

  if (targets.length === 0) {
    return <p className="text-sm">There is no other register you can move {count === 1 ? "this asset" : "these assets"} to. Ask an administrator for Manage access to the register it should go to.</p>;
  }

  return (
    <form onSubmit={formAction} className="min-w-0 space-y-5">
      {options.assets.map((asset) => <input key={asset.id} type="hidden" name="assetId" value={asset.id} />)}
      {options.kinds?.map((kind) => <input key={kind.id} type="hidden" name="kindId" value={kind.id} />)}
      <input type="hidden" name="registerId" value={registerId} />
      <p className="text-sm text-muted-foreground">
        {count === 1 ? options.assets[0].label : `${count} assets`} · now: {[...now].join(", ")}
        {options.skipped > 0 ? ` · ${options.skipped} left out, because you can't change ${options.skipped === 1 ? "it" : "them"}` : ""}
      </p>

      <fieldset>
        <legend className="mb-2 text-sm font-medium">1. Who should look after {count === 1 ? "it" : "them"}?</legend>
        <div className="flex flex-wrap gap-2">
          {targets.map((target) => (
            <button
              key={target.id}
              type="button"
              aria-pressed={target.id === registerId}
              onClick={() => {
                setRegisterId(target.id);
                setCategoryId(target.categories.length === 1 ? target.categories[0].id : "");
              }}
              className={cn(
                "rounded-md border px-3 py-1.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/30",
                target.id === registerId ? "border-primary bg-primary/10 font-medium text-primary" : "border-border hover:bg-muted",
              )}
            >
              {target.name}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">2. What should move?</legend>
        {options.kinds ? (
          <label className="flex gap-2.5 text-sm">
            <input type="radio" name="scope" value="kind" checked={scope === "kind"} onChange={() => setScope("kind")} className="mt-1" />
            <span>
              Everything in {kindNames}
              <span className="block text-muted-foreground">{kindTotal} now, and any added later</span>
            </span>
          </label>
        ) : null}
        <label className="flex gap-2.5 text-sm">
          <input type="radio" name="scope" value="only" checked={scope === "only"} onChange={() => setScope("only")} className="mt-1" />
          <span>
            {count === 1 ? "Only this one" : `Only these ${count}`}
            <span className="block text-muted-foreground">You choose what kind {count === 1 ? "it is" : "they are"} in the new register</span>
          </span>
        </label>
      </fieldset>

      {scope === "only" && register ? (
        register.categories.length > 0 ? (
          <div>
            <label htmlFor={`${fieldId}-kind`} className="text-sm font-medium">What kind of asset in {register.name}?</label>
            <select
              id={`${fieldId}-kind`}
              name="categoryId"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className="mt-1 flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
            >
              <option value="">Choose a kind</option>
              {register.categories.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}
            </select>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {register.name} has no kinds of asset yet, so a single asset can&apos;t go there.
            {options.kinds ? ` Move everything in ${kindNames} instead.` : " Ask an administrator to add one."}
          </p>
        )
      ) : null}

      <p className="rounded-md bg-muted px-3 py-2.5 text-sm" aria-live="polite" data-testid="move-register-summary">
        {register ? moveSummary({ scope, registerName: register.name, count, kinds: options.kinds }) : "Choose a register to see what will change."}
      </p>
      {state.status === "error" ? <p role="alert" className="text-sm text-destructive">{state.message}</p> : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
        <Button type="submit" disabled={!ready || pending}>{pending ? "Moving…" : register ? `Move to ${register.name}` : "Move"}</Button>
      </DialogFooter>
    </form>
  );
}

/** "Move to another register" for the list's bulk bar. */
export function BulkMoveRegisterButton() {
  const { ids, clear } = useSelectedIds();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)} disabled={ids.length === 0}>
        <FolderInput aria-hidden />
        Move to another register
      </Button>
      <MoveRegisterDialog
        open={open}
        onOpenChange={setOpen}
        ids={ids}
        onMoved={() => {
          clear();
          router.refresh();
        }}
      />
    </>
  );
}
