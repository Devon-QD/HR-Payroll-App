"use client";

import { useState } from "react";
import { Send } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { formatDisplayDate } from "@/src/lib/format";
import { useChange } from "@/src/modules/governance/components/use-change";
import { countCampaign, endCampaign, sendCampaign } from "@/src/modules/signoff/actions/policy-people";
import type { AudienceOptions, CampaignView } from "@/src/modules/signoff/data/get-sign-off";

const SELECT = "mt-1.5 h-10 w-full rounded-lg border border-input bg-card px-3 text-sm";
type Option = { id: string; name: string };

function Ticks({ label, options, ticked, onChange }: { label: string; options: Option[]; ticked: string[]; onChange: (next: string[]) => void }) {
  const [find, setFind] = useState("");
  const shown = find ? options.filter((o) => o.name.toLowerCase().includes(find.toLowerCase())) : options;
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      {options.length > 10 ? <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find" aria-label={`Find in ${label.toLowerCase()}`} /> : null}
      <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border border-border p-2.5">
        {shown.map((o) => (
          <label key={o.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={ticked.includes(o.id)} onChange={(e) => onChange(e.target.checked ? [...ticked, o.id] : ticked.filter((t) => t !== o.id))} />
            {o.name}
          </label>
        ))}
        {shown.length === 0 ? <p className="text-xs text-muted-foreground">Nothing to choose from.</p> : null}
      </div>
    </fieldset>
  );
}

/** Send chosen policies to chosen people. Shows how many before anything goes out. */
export function CampaignDrawer({ policies, options, people, today }: { policies: { id: string; title: string }[]; options: AudienceOptions; people: Option[]; today: string }) {
  const [open, setOpen] = useState(false);
  const blank = { name: "", policyIds: [] as string[], audienceKind: "ALL", audienceIds: [] as string[], dueOn: "", renew: false };
  const [form, setForm] = useState(blank);
  const [count, setCount] = useState<{ people: number; toDo: number } | null>(null);
  const change = useChange();
  const [problem, setProblem] = useState<string | null>(null);
  const [counting, setCounting] = useState(false);
  const edit = (next: Partial<typeof form>) => { setForm({ ...form, ...next }); setCount(null); setProblem(null); };
  const lists: Record<string, Option[]> = { DEPARTMENT: options.departments, POSITION: options.positions, LOCATION: options.locations, ROLE: options.roles, PEOPLE: people };
  const check = async () => {
    setCounting(true);
    setProblem(null);
    try {
      const result = await countCampaign(form);
      if (result.ok) setCount({ people: result.people!, toDo: result.toDo! });
      else setProblem(result.message);
    } catch {
      setProblem("It could not be checked. Try again.");
    }
    setCounting(false);
  };
  const ready = form.name.trim().length >= 3 && form.policyIds.length > 0 && (form.audienceKind === "ALL" || form.audienceIds.length > 0);

  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={<Button type="button" variant="outline" data-testid="new-campaign"><Send />Send to people</Button>}
      title="Send policies to people"
      description="Use this for a yearly reminder, or to ask people a policy is not normally for."
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          {count ? (
            <Button type="button" disabled={change.pending || count.toDo === 0} onClick={() => change.run(() => sendCampaign(form, count.toDo), () => { setOpen(false); setForm(blank); setCount(null); })}>
              {change.pending ? "Sending…" : `Ask ${count.toDo} ${count.toDo === 1 ? "person" : "people"}`}
            </Button>
          ) : (
            <Button type="button" disabled={!ready || counting} onClick={check}>{counting ? "Checking…" : "Check who"}</Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <label className="block text-sm font-medium">Name<Input value={form.name} maxLength={160} onChange={(e) => edit({ name: e.target.value })} placeholder="e.g. Yearly policies 2027" className="mt-1.5" /></label>
        <Ticks label="Policies" options={policies.map((p) => ({ id: p.id, name: p.title }))} ticked={form.policyIds} onChange={(policyIds) => edit({ policyIds })} />
        <label className="block text-sm font-medium">
          Who to ask
          <select className={SELECT} value={form.audienceKind} onChange={(e) => edit({ audienceKind: e.target.value, audienceIds: [] })}>
            <option value="ALL">All staff</option>
            <option value="DEPARTMENT">Departments</option>
            <option value="POSITION">Positions</option>
            <option value="LOCATION">Locations</option>
            <option value="ROLE">Roles</option>
            <option value="PEOPLE">Chosen people</option>
          </select>
        </label>
        {form.audienceKind === "ALL" ? null : <Ticks key={form.audienceKind} label="Choose" options={lists[form.audienceKind] ?? []} ticked={form.audienceIds} onChange={(audienceIds) => edit({ audienceIds })} />}
        <label className="block text-sm font-medium">Finish by <span className="font-normal text-muted-foreground">(optional)</span><Input type="date" min={today} value={form.dueOn} onChange={(e) => edit({ dueOn: e.target.value })} className="mt-1.5" /></label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={form.renew} onChange={(e) => edit({ renew: e.target.checked })} />
          <span>Ask people who have already done it to do it again<span className="block text-xs text-muted-foreground">What they did before is kept.</span></span>
        </label>
        {count ? (
          <p className="rounded-lg bg-muted/50 p-3 text-sm" data-testid="campaign-count">
            {count.people} {count.people === 1 ? "person" : "people"} in this group.{" "}
            {count.toDo === 0 ? "All of them have already done it." : count.toDo < count.people ? `${count.people - count.toDo} already done, so ${count.toDo} will be asked.` : "All of them will be asked."}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">People without an active login can&apos;t be asked. Anyone who joins the group later is not added.</p>
        {problem || change.error ? <p role="alert" className="text-sm text-destructive">{problem ?? change.error}</p> : null}
      </div>
    </Drawer>
  );
}

export function CampaignList({ campaigns }: { campaigns: CampaignView[] }) {
  const change = useChange();
  return (
    <ul className="divide-y divide-border rounded-lg border border-border" data-testid="campaigns">
      {campaigns.map((c) => (
        <li key={c.id} className="space-y-2 px-3 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-heading">{c.name}</p>
              <p className="text-xs text-muted-foreground">
                {c.policies.join(", ")} · {c.audience} · started {formatDisplayDate(c.startedAt)} by {c.startedBy}
                {c.dueOn ? ` · by ${formatDisplayDate(c.dueOn)}` : ""}{c.renew ? " · everyone does it again" : ""}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-sm tabular-nums">{c.done} of {c.total} done</span>
              {c.closed ? <Badge variant="secondary">Closed</Badge> : <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={() => change.run(() => endCampaign(c.id))}>Stop asking</Button>}
            </div>
          </div>
          {c.outstanding.length ? (
            <details>
              <summary className="cursor-pointer text-sm font-medium text-primary">{c.outstanding.length} {c.outstanding.length === 1 ? "person" : "people"} {c.closed ? "did not finish" : "still to finish"}</summary>
              <ul className="mt-1 max-h-60 overflow-y-auto text-sm text-muted-foreground">{c.outstanding.map((p, i) => <li key={i}>{p.name}{c.policies.length > 1 ? `: ${p.policies.join(", ")}` : ""}</li>)}</ul>
            </details>
          ) : null}
        </li>
      ))}
      {change.error ? <li role="alert" className="px-3 py-2 text-sm text-destructive">{change.error}</li> : null}
    </ul>
  );
}
