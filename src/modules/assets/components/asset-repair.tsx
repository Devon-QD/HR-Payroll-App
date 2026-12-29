"use client";

import { Wrench } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatDisplayDate } from "@/src/lib/format";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { assetBackFromRepair, changeAssetRepair, sendAssetForRepair, type MaintenanceFormState } from "@/src/modules/assets/actions/manage-maintenance";
import type { RepairView } from "@/src/modules/assets/data/get-repairs";
import { ASSET_CONDITIONS, labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { awayText, repairDue } from "@/src/modules/assets/lib/repairs";

export type RepairWindow = "send" | "change" | "back" | null;
export type AssetRepairProps = {
  assetId: string;
  assetNumber: string;
  status: string;
  condition: string;
  /** A person or an office has it. */
  held: boolean;
  view: RepairView;
  canAct: boolean;
  showsCost: boolean;
  suppliers: string[];
  today: string;
  /** Show the repair line on the page, not only the windows. */
  line?: boolean;
  window: RepairWindow;
  onWindow: (window: RepairWindow) => void;
};

const idle: MaintenanceFormState = { status: "idle", message: "" };
const label = "grid gap-1.5 text-sm font-medium";
const select = "h-9 w-full rounded-md border border-input bg-card px-3 text-sm font-normal";

/** A form in a window: it says how it went and closes itself. */
export function AssetWindowForm({ action, assetId, submit, onClose, children }: { action: typeof sendAssetForRepair; assetId: string; submit: string; onClose: () => void; children: React.ReactNode }) {
  const [state, formAction, pending] = useKeepValuesFormAction(async (prev: MaintenanceFormState, formData: FormData) => {
    const result = await action(prev, formData);
    if (result.status === "success") {
      toast.success(result.message);
      onClose();
    }
    return result;
  }, idle, { resetOnSuccess: true });
  return (
    <form onSubmit={formAction} className="grid gap-3">
      <input type="hidden" name="assetId" value={assetId} />
      {children}
      {state.status === "error" ? <p role="alert" className="text-sm text-destructive">{state.message}</p> : null}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : submit}</Button>
      </DialogFooter>
    </form>
  );
}

/** What is wrong, who has it and when it is due: asked when it goes, and open to change while it is away. */
function Details({ view, suppliers }: { view: RepairView; suppliers: string[] }) {
  const { open, reported } = view;
  return (
    <>
      <label className={label}>
        What is wrong?
        <Textarea name="fault" required rows={2} maxLength={300} defaultValue={open?.fault ?? reported?.notes.slice(0, 300) ?? ""} className="font-normal" />
        {!open && reported ? <span className="text-xs font-normal text-muted-foreground">{`Reported by ${reported.by} on ${formatDisplayDate(reported.on)}.`}</span> : null}
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          Who is repairing it? (optional)
          <Input name="supplierName" maxLength={160} list="repair-suppliers" autoComplete="off" defaultValue={open?.supplier ?? ""} className="font-normal" />
        </label>
        <label className={label}>
          Due back (optional)
          <Input name="dueBackOn" type="date" min={open?.sentOn} defaultValue={open?.dueBackOn ?? ""} className="font-normal" />
        </label>
      </div>
      <label className={label}>
        Job number (optional)
        <Input name="reference" maxLength={120} defaultValue={open?.reference ?? ""} className="font-normal" />
      </label>
      <datalist id="repair-suppliers">{suppliers.map((name) => <option key={name} value={name} />)}</datalist>
    </>
  );
}

/** The line at the top of an asset in repair, and the windows to send it and record it back. */
export function AssetRepair({ assetId, assetNumber, status, condition, held, view, canAct, showsCost, suppliers, today, line = true, window, onWindow }: AssetRepairProps) {
  const close = () => onWindow(null);
  const { open, reported } = view;
  const away = status === "IN_REPAIR";
  const due = open ? repairDue(open.dueBackOn, today) : null;
  const ended = ["RETIRED", "LOST", "STOLEN"].includes(status);
  return (
    <>
      {line && (away || (reported && !ended)) ? (
        <section aria-label="Repair" data-testid="asset-repair" className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3">
          <Wrench aria-hidden className="size-5 shrink-0 text-warning-ink" />
          <div className="min-w-0 flex-1 basis-60 text-sm">
            <p className="flex flex-wrap items-center gap-2 font-medium text-heading">
              {open ? awayText(open.supplier, formatDisplayDate(open.sentOn)) : away ? "In repair" : "Damage reported"}
              {due?.state === "overdue" ? <Badge variant="destructive">{due.label}</Badge> : null}
            </p>
            <p className="break-words text-muted-foreground">
              {open
                ? [open.fault, open.dueBackOn ? `Due back ${formatDisplayDate(open.dueBackOn)}` : "No date given", open.reference ? `Job ${open.reference}` : null, open.sentBy ? `Sent by ${open.sentBy}` : null].filter(Boolean).join(" · ")
                : reported
                  ? `${reported.notes} · ${reported.by}, ${formatDisplayDate(reported.on)}`
                  : "Nobody recorded where it was sent."}
            </p>
          </div>
          {canAct ? (
            <div className="flex flex-wrap gap-2">
              {open ? <Button type="button" size="sm" variant="ghost" onClick={() => onWindow("change")}>Change</Button> : <Button type="button" size="sm" variant={away ? "outline" : "default"} onClick={() => onWindow("send")}>Send for repair</Button>}
              {away ? <Button type="button" size="sm" onClick={() => onWindow("back")}>Back from repair</Button> : null}
            </div>
          ) : null}
        </section>
      ) : null}
      {canAct ? (
        <Dialog open={window !== null} onOpenChange={(value) => { if (!value) close(); }}>
          {window === "back" ? (
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>{`${assetNumber} is back from repair`}</DialogTitle>
                <DialogDescription>{held ? "It goes back to whoever has it." : "If it was fixed, it is ready to give out again."}</DialogDescription>
              </DialogHeader>
              <AssetWindowForm action={assetBackFromRepair} assetId={assetId} submit="Save" onClose={close}>
                <fieldset className="flex flex-wrap gap-4 text-sm">
                  <legend className="mb-1.5 text-sm font-medium">Was it fixed?</legend>
                  <label className="flex items-center gap-2"><input type="radio" name="result" value="FIXED" defaultChecked className="size-4" />Yes</label>
                  <label className="flex items-center gap-2"><input type="radio" name="result" value="NOT_FIXED" className="size-4" />No</label>
                </fieldset>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className={label}>Back on<Input name="backOn" type="date" required max={today} min={open?.sentOn} defaultValue={today} className="font-normal" /></label>
                  <label className={label}>
                    Condition now
                    <select name="condition" defaultValue={condition} className={select}>{ASSET_CONDITIONS.map((c) => <option key={c} value={c}>{labelAssetEnum(c)}</option>)}</select>
                  </label>
                </div>
                <label className={label}>What was done? (optional)<Input name="done" maxLength={160} placeholder="e.g. Replaced the screen" className="font-normal" /></label>
                {showsCost ? <label className={label}>Cost (optional)<Input name="cost" inputMode="decimal" className="font-normal" /></label> : null}
              </AssetWindowForm>
            </DialogContent>
          ) : window ? (
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>{window === "send" ? `Send ${assetNumber} for repair` : "Change the repair"}</DialogTitle>
                <DialogDescription>{window === "send" ? (held ? "It stays in the name of whoever has it." : "It cannot be given out until it is back.") : "A new date from the repairer, or a detail to put right."}</DialogDescription>
              </DialogHeader>
              <AssetWindowForm action={window === "send" ? sendAssetForRepair : changeAssetRepair} assetId={assetId} submit={window === "send" ? "Send for repair" : "Save"} onClose={close}>
                <Details view={view} suppliers={suppliers} />
                {window === "send" ? <label className={label}>Sent on<Input name="sentOn" type="date" required max={today} defaultValue={today} className="font-normal" /></label> : null}
              </AssetWindowForm>
            </DialogContent>
          ) : null}
        </Dialog>
      ) : null}
    </>
  );
}
