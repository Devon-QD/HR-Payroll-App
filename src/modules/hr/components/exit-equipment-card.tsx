"use client";

import Link from "next/link";
import { useState } from "react";
import { CircleAlert, CircleCheck, Laptop } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { CalmCard, EmptyLine } from "@/src/components/record/detail";
import { FieldLabel } from "@/src/components/ui/field";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { returnEmployeeAsset } from "@/src/modules/assets/actions/manage-asset";
import { ASSET_CONDITIONS, labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { EXCEPTION_KINDS, EXCEPTION_LABEL } from "@/src/modules/assets/lib/exit-assets";
import { useChange } from "@/src/modules/governance/components/use-change";
import { decideExitEquipment } from "@/src/modules/hr/actions/manage-exit";
import type { ExitItemView, ExitView } from "@/src/modules/hr/data/get-exit-view";

const SELECT = "mt-1.5 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm";

const BADGE: Record<ExitItemView["state"], { text: string; tone: "outline" | "secondary" | "destructive" | "default" }> = {
  OPEN: { text: "With them", tone: "outline" },
  CHECKING: { text: "Being checked", tone: "default" },
  MISSING: { text: "Missing", tone: "destructive" },
  CLEARED: { text: "Settled", tone: "secondary" },
  EXCEPTION: { text: "Exception", tone: "outline" },
};

function Item({ item, view }: { item: ExitItemView; view: ExitView }) {
  const change = useChange();
  const [ask, setAsk] = useState<"return" | "except" | "undo" | null>(null);
  const [date, setDate] = useState(todayIsoDate());
  const [condition, setCondition] = useState(item.condition);
  const [next, setNext] = useState(item.isComputer ? "AWAITING_CHECK" : "AVAILABLE");
  const [kind, setKind] = useState("");
  const [note, setNote] = useState("");
  const [place, setPlace] = useState("");
  const open = (what: "return" | "except" | "undo") => { change.clear(); setNote(""); setKind(item.state === "MISSING" ? "MISSING" : ""); setAsk(what); };
  const giveBack = async () => {
    const data = new FormData();
    for (const [key, value] of Object.entries({ assetId: item.assetId, employeeId: view.employeeId, returnedAt: date, conditionAtReturn: condition, nextStatus: next, notes: note, toLocationId: place, checked: "yes" })) data.set(key, value);
    const result = await returnEmployeeAsset({ status: "idle", message: "" }, data);
    return { ok: result.status === "success", message: result.message };
  };
  const badge = BADGE[item.state];
  const id = `exit-${item.assetId}`;
  return (
    <li className="space-y-1.5 py-3" data-testid="exit-asset" data-state={item.state}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-56 items-start gap-3 text-sm">
          {item.outstanding ? <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning-ink" /> : <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />}
          <div className="min-w-0 space-y-0.5">
            <p className="flex flex-wrap items-center gap-2">
              <Link href={`/assets/${item.assetId}`} className="font-medium underline-offset-2 hover:underline">{item.number}</Link>
              <span className="text-muted-foreground">{item.name}</span>
              <Badge variant={badge.tone}>{badge.text}</Badge>
            </p>
            <p className="text-xs text-muted-foreground">
              {[
                item.state === "OPEN" ? (item.staysInOffice ? "Stays in the office: check it is there and record its condition." : "To bring back.") : null,
                item.outcome ? `${item.outcome}.` : null,
                item.exception ? `${item.exception.label}: ${item.exception.reason}` : null,
                item.added ? `Given to them on ${formatDisplayDate(item.added)}, after the exit started.` : null,
              ].filter(Boolean).join(" ")}
            </p>
            <WhoDidWhat steps={item.steps} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {view.canReturn && (item.state === "OPEN" || item.state === "EXCEPTION") ? <Button type="button" size="sm" variant="outline" onClick={() => open("return")}>{item.staysInOffice ? "Checked" : "Returned"}</Button> : null}
          {item.state === "CHECKING" ? <Button nativeButton={false} size="sm" variant="outline" render={<Link href={`/assets/${item.assetId}`} />}>Open to finish the check</Button> : null}
          {view.canExcept && item.id && item.outstanding ? <Button type="button" size="sm" variant="ghost" onClick={() => open("except")}>Allow an exception</Button> : null}
          {view.canExcept && item.id && item.state === "EXCEPTION" ? <Button type="button" size="sm" variant="ghost" onClick={() => open("undo")}>End exception</Button> : null}
        </div>
      </div>
      <Dialog open={ask != null} onOpenChange={(value) => { if (!value && !change.pending) setAsk(null); }}>
        {ask === "return" ? (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{item.staysInOffice ? "Checked in the office" : "Record the return"}</DialogTitle>
              <DialogDescription>{item.number}, {item.name}. This also updates the Asset Register.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><FieldLabel htmlFor={`${id}-date`}>Date</FieldLabel><Input id={`${id}-date`} type="date" className="mt-1.5" max={todayIsoDate()} value={date} onChange={(e) => setDate(e.target.value)} /></div>
              <div><FieldLabel htmlFor={`${id}-condition`}>Condition</FieldLabel>
                <select id={`${id}-condition`} className={SELECT} value={condition} onChange={(e) => setCondition(e.target.value)}>{ASSET_CONDITIONS.map((c) => <option key={c} value={c}>{labelAssetEnum(c)}</option>)}</select>
              </div>
            </div>
            <div><FieldLabel htmlFor={`${id}-next`}>What happens next</FieldLabel>
              <select id={`${id}-next`} className={SELECT} value={next} onChange={(e) => setNext(e.target.value)}>
                <option value="AWAITING_CHECK">{item.isComputer ? "Needs checking or its data removed" : "Needs checking"}</option>
                <option value="AVAILABLE">{item.isComputer ? "Checked and data removed: ready to issue" : "Ready to issue"}</option>
                <option value="IN_REPAIR">Needs repair</option>
                <option value="RETIRED">Retire it</option>
              </select>
            </div>
            <div><FieldLabel htmlFor={`${id}-place`}>Where is it going?</FieldLabel>
              <select id={`${id}-place`} className={SELECT} value={place} onChange={(e) => setPlace(e.target.value)}>
                <option value="">Where it was kept before</option>
                {view.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div><FieldLabel htmlFor={`${id}-note`}>Notes, such as missing accessories</FieldLabel><Textarea id={`${id}-note`} className="mt-1.5" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={change.pending} onClick={() => setAsk(null)}>Cancel</Button>
              <Button type="button" disabled={change.pending || !date} onClick={() => change.run(giveBack, () => setAsk(null))}>{change.pending ? "Saving…" : "Save"}</Button>
            </DialogFooter>
          </DialogContent>
        ) : ask ? (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{ask === "except" ? "Allow an exception" : "End the exception"}</DialogTitle>
              <DialogDescription>{ask === "except" ? `${item.number}, ${item.name}. They can then be cleared without it. The Asset Register does not change, and nothing is taken from their pay.` : `${item.number} then has to be returned or settled again.`}</DialogDescription>
            </DialogHeader>
            {ask === "except" ? (
              <div><FieldLabel htmlFor={`${id}-kind`}>Why</FieldLabel>
                <select id={`${id}-kind`} className={SELECT} value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Choose</option>{EXCEPTION_KINDS.map((k) => <option key={k} value={k}>{EXCEPTION_LABEL[k]}</option>)}</select>
              </div>
            ) : null}
            <div><FieldLabel htmlFor={`${id}-reason`}>Reason and what was agreed</FieldLabel><Textarea id={`${id}-reason`} className="mt-1.5" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={change.pending} onClick={() => setAsk(null)}>Cancel</Button>
              <Button type="button" disabled={change.pending || note.trim().length < 5 || (ask === "except" && !kind)} onClick={() => change.run(() => decideExitEquipment({ itemId: item.id!, kind: ask === "except" ? kind : null, reason: note }), () => setAsk(null))}>{change.pending ? "Saving…" : ask === "except" ? "Allow" : "End exception"}</Button>
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>
    </li>
  );
}

/** Their equipment, from the Asset Register as it is now. */
export function ExitEquipmentCard({ view }: { view: ExitView }) {
  const open = view.items.filter((i) => i.outstanding).length;
  return (
    <CalmCard id="equipment" className="scroll-mt-24" icon={Laptop} title="Equipment" meta={<span className="text-sm text-muted-foreground" data-testid="exit-assets-left">{view.items.length === 0 ? "None held" : open === 0 ? "All settled" : `${open} to settle`}</span>}>
      {view.items.length === 0 ? <EmptyLine>They hold no equipment. Anything given to them before the exit is finished is added here.</EmptyLine> : <ul className="divide-y divide-border">{view.items.map((item) => <Item key={item.assetId} item={item} view={view} />)}</ul>}
    </CalmCard>
  );
}
