"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, ShieldCheck, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DataTable } from "@/src/components/app/collection";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { Modal } from "@/src/components/app/overlays/modal";
import { EmptyState } from "@/src/components/app/states/states";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { RemoveInErrorDialog } from "@/src/components/app/overlays/remove-in-error-dialog";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { acceptFallback, arrangeCover, deleteAuthorityGroup, endAuthority, removeAuthorityInError, saveAuthority, saveAuthorityGroup, setAuthorityGroupActive, stopCover } from "@/src/modules/governance/actions/workspace";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { ActingRow, AuthorityView, CoverNeed } from "@/src/modules/governance/data/authority-view";
import { CAPACITY_LABEL, type Capacity } from "@/src/modules/governance/lib/authority";
import { ACTION_LABEL, HUMAN_ACTIONS, ONLY_SUBJECT_ACTIONS, type StageAction } from "@/src/modules/governance/lib/model";

const dates = (from: string, to: string | null) => `${formatDisplayDate(from)} ${to ? `to ${formatDisplayDate(to)}` : "onwards"}`;
export type Tab = "cover" | "authorities" | "groups";
type CoverDraft = { fromUserId: string; toUserId: string; from: string; to: string; actions: string[]; requestTypes: string[]; scopeType: string; scopeId: string; maxDays: string; maxAmount: string; sourceAuthorityId: string; reason: string; documentReference: string; allowSubdelegation: boolean; leaveRequestId: string | null };

const newCover = (need?: CoverNeed): CoverDraft => ({ fromUserId: need?.officerUserId ?? "", toUserId: need?.suggestion?.userId ?? "", from: need ? (need.from < todayIsoDate() ? todayIsoDate() : need.from) : todayIsoDate(), to: need?.to ?? "", actions: need?.actions.length ? need.actions : ["APPROVE"], requestTypes: need?.requestTypes.length ? need.requestTypes : ["leave"], scopeType: "ORGANIZATION", scopeId: "", maxDays: "", maxAmount: "", sourceAuthorityId: "", reason: need ? "On leave" : "", documentReference: "", allowSubdelegation: false, leaveRequestId: need?.leaveRequestId ?? null });

export function AuthorityWorkspace({ view: v, canManage, canArrange, full, openNeed, openTab = "cover" }: { view: AuthorityView; canManage: boolean; /** May arrange cover for someone. */ canArrange: boolean; full: boolean; openNeed: string | null; openTab?: Tab }) {
  const requested = v.needs.find((n) => n.id === openNeed && n.canArrange && !n.resolvedBy && n.status !== "COVERED");
  const [tab, setTab] = useState<Tab>(full && !requested ? openTab : "cover");
  const [draft, setDraft] = useState<CoverDraft | null>(requested ? newCover(requested) : null);
  const [authority, setAuthority] = useState<boolean | ActingRow>(false);
  const [group, setGroup] = useState<AuthorityView["groups"][number] | "new" | null>(null);
  const [ending, setEnding] = useState<{ kind: "cover" | "authority" | "fallback"; id: string; title: string; to?: string | null } | null>(null);
  const change = useChange();
  const deletionAllowed = useRecordDeletionAllowed();
  const [confirm, confirmDialog] = useConfirm();
  const [removingAuthority, setRemovingAuthority] = useState<{ id: string; reference: string } | null>(null);
  const removeGroup = async (g: AuthorityView["groups"][number]) => {
    const held = v.authorities.filter((a) => a.holderType === "GROUP" && a.holderId === g.id && !a.ended).length;
    if (held) {
      const off = await confirm({
        title: `"${g.name}" can't be deleted yet`,
        description: `${held} signing ${held === 1 ? "authority is" : "authorities are"} held by it. Revoke ${held === 1 ? "it" : "them"} first${g.isActive ? ", or switch the group off so it signs nothing." : "."}`,
        confirmLabel: g.isActive ? "Switch it off" : "OK",
      });
      if (off && g.isActive) change.run(() => setAuthorityGroupActive({ id: g.id, active: false }));
      return;
    }
    const ok = await confirm({
      title: `Delete "${g.name}"?`,
      description: "The group and its member list are removed for good. If a workflow still has a step for it, you'll be told and nothing is deleted.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (ok) change.run(() => deleteAuthorityGroup(g.id));
  };
  const context = (codes: string[]) => (codes.length === 0 || codes.includes("*") ? "Everything" : codes.map((c) => v.contexts.find((x) => x.code === c)?.name ?? c).join(", "));
  const actionText = (list: string[]) => (list.length ? list.map((a) => ACTION_LABEL[a as StageAction] ?? a).join(", ") : "Every action");
  const open = v.needs.filter((n) => n.status !== "COVERED" && !n.resolvedBy);
  const close = () => { setDraft(null); setAuthority(false); setGroup(null); setEnding(null); change.clear(); };

  return (
    <div className="space-y-5">
      {full ? (
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Authority">
          {([["cover", "Temporary cover"], ["authorities", "Signing authorities"], ["groups", "Groups and committees"]] as const).map(([id, text]) => <Button key={id} type="button" role="tab" aria-selected={tab === id} size="sm" variant={tab === id ? "default" : "outline"} onClick={() => setTab(id)}>{text}</Button>)}
          <div className="ml-auto flex gap-2">
            {tab === "cover" && canArrange ? <Button type="button" size="sm" onClick={() => setDraft(newCover())}><Plus />Arrange cover</Button> : null}
            {tab === "authorities" && canManage ? <Button type="button" size="sm" onClick={() => setAuthority(true)}><Plus />Give signing authority</Button> : null}
            {tab === "groups" && canManage ? <Button type="button" size="sm" onClick={() => setGroup("new")}><Plus />New group</Button> : null}
          </div>
        </div>
      ) : null}

      {tab === "cover" ? (
        <>
          <p className="rounded-xl border border-info/40 bg-info-bg p-3 text-sm">Temporary cover is signing authority only. The person covering keeps their own position, duties, manager, pay and system access, and signs in their own name.</p>
          {open.length ? (
            <section className="space-y-3" data-testid="cover-needs">
              <h2 className="font-semibold text-heading">Cover to arrange</h2>
              {open.map((n) => (
                <article key={n.id} className="space-y-3 rounded-xl border border-warning/40 bg-card p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2"><h3 className="font-medium">{n.officer}</h3><span className="text-muted-foreground">{dates(n.from, n.to)}</span><Badge variant={n.status === "OPEN" ? "destructive" : "warning"}>{n.status === "OPEN" ? "Some requests would be held" : "Goes up the line without cover"}</Badge></div>
                  {n.duties.length ? <p className="text-muted-foreground">Signs: {n.duties.map((d) => `${d.requestType}, ${d.stageName} (${d.people} ${d.people === 1 ? "person" : "people"})`).join("; ")}</p> : null}
                  <ul className="space-y-1">{n.periods.map((p) => <li key={p.from}><span className="text-muted-foreground">{dates(p.from, p.to)}: </span>{p.held ? "Nobody could sign everything" : p.by.map((b) => `${b.name} (${CAPACITY_LABEL[b.capacity as Capacity] ?? b.capacity})`).join(", ")}</li>)}</ul>
                  {n.conflicts.map((c) => <p key={c} className="text-warning-ink">{c}</p>)}
                  {n.suggestion ? <p>Suggested: <span className="font-medium">{n.suggestion.name}</span>. {n.suggestion.why} Nothing is granted until you arrange it.</p> : null}
                  <div className="flex flex-wrap gap-2">
                    {n.canArrange ? <Button type="button" size="sm" onClick={() => setDraft(newCover(n))}>Arrange cover</Button> : null}
                    {n.canArrange && n.status === "FALLBACK" ? <Button type="button" size="sm" variant="outline" onClick={() => setEnding({ kind: "fallback", id: n.id, title: `Let ${n.officer}'s requests go up the line` })}>Let requests go up the line</Button> : null}
                    {n.leaveRequestId ? <Button nativeButton={false} size="sm" variant="outline" render={<Link href={`/people/leave/${n.leaveRequestId}`} />}>Open leave request</Button> : null}
                  </div>
                </article>
              ))}
            </section>
          ) : null}
          <DataTable
            caption="Temporary signing authority"
            rows={v.covers}
            getRowId={(r) => r.id}
            empty={<EmptyState icon={ShieldCheck} title="No temporary cover" description="Cover for officers who are away appears here." />}
            columns={[
              { id: "officer", header: "Officer", card: "title", cell: (r) => <div><p className="font-medium">{r.officer}</p><p className="text-xs text-muted-foreground">{r.reference ?? "Older hand-over"}</p></div> },
              { id: "by", header: "Signs for them", cell: (r) => <div><p>{r.substitute}</p><WhoDidWhat stacked steps={r.authorisedBy ? [{ action: "Authorised", name: r.authorisedBy, at: null }] : []} /></div> },
              { id: "dates", header: "Dates", nowrap: true, cell: (r) => dates(r.from, r.to) },
              { id: "reach", header: "Covers", hideBelow: "md", cell: (r) => <div><p>{actionText(r.actions)}</p><p className="text-xs text-muted-foreground">{context(r.requestTypes)} · {r.scope}{r.allowSubdelegation ? " · may be passed on" : ""}</p></div> },
              { id: "state", header: "State", card: "badges", cell: (r) => <Badge variant={r.state === "Active" ? "success" : r.state === "Upcoming" ? "info" : "secondary"}>{r.state}</Badge> },
              { id: "act", header: "", align: "end", cell: (r) => (r.canEnd ? <Button type="button" size="sm" variant="outline" onClick={() => setEnding({ kind: "cover", id: r.id, title: `End ${r.reference ?? "this hand-over"}`, to: r.to })}>End or shorten</Button> : r.endedReason ? <span className="text-xs text-muted-foreground">{r.endedReason}</span> : null) },
            ]}
          />
        </>
      ) : null}

      {tab === "authorities" ? (
        <>
          {!v.requireExplicitAuthority ? <p className="text-sm text-muted-foreground">Right now an officer on the route may sign without a listed authority, unless they are only acting in the position. Change this under Approval policy.</p> : null}
          {v.acting.length ? (
            <section aria-labelledby="acting-title" className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
              <div><h2 id="acting-title" className="font-medium">Acting appointments</h2><p className="text-muted-foreground">Acting in a position does not let someone sign for it. Say what they may sign. It ends with the appointment.</p></div>
              <ul className="divide-y divide-border">{v.acting.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1 basis-56"><p className="font-medium"><Link className="underline-offset-4 hover:underline" href={a.href}>{a.person}, acting {a.position}</Link></p><p className="text-xs text-muted-foreground">{dates(a.from, a.to)}{a.hasAccount ? "" : " · has no login, so can't sign"}</p></div>
                  {a.upcoming ? <Badge variant="outline">Not started</Badge> : null}
                  {a.signs.length ? a.signs.map((s) => <Badge key={s.id} variant="info">{s.name} · {s.reference}</Badge>) : <Badge variant="warning">Signs nothing yet</Badge>}
                  {canManage && !a.own ? <Button type="button" size="sm" variant="outline" aria-label={`Give signing authority to ${a.person}, acting ${a.position}`} onClick={() => setAuthority(a)}>Give signing authority</Button> : null}
                </li>
              ))}</ul>
            </section>
          ) : null}
          <DataTable
            caption="Signing authorities"
            rows={v.authorities}
            getRowId={(r) => r.id}
            empty={<EmptyState icon={ShieldCheck} title="No signing authorities" description="Say who may sign what, for whom and up to what limit." />}
            columns={[
              { id: "name", header: "Authority", card: "title", cell: (r) => <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted-foreground">{r.reference}</p></div> },
              { id: "holder", header: "Held by", cell: (r) => r.holder },
              { id: "actions", header: "May", cell: (r) => <div><p>{actionText(r.actions)}</p><p className="text-xs text-muted-foreground">{context(r.requestTypes)}</p></div> },
              { id: "scope", header: "For", hideBelow: "md", cell: (r) => <div><p>{r.scope}</p><p className="text-xs text-muted-foreground">{[r.maxDays ? `Up to ${r.maxDays} days` : null, r.maxAmount ? `Up to ${r.maxAmount.toLocaleString("en-TT")}` : null, r.canDelegate ? "Holder may arrange cover" : null].filter(Boolean).join(" · ")}</p></div> },
              { id: "dates", header: "Dates", nowrap: true, hideBelow: "lg", cell: (r) => dates(r.from, r.to) },
              { id: "act", header: "", align: "end", card: "badges", cell: (r) => <div className="flex flex-wrap items-center justify-end gap-1">{r.ended ? <Badge variant="secondary">Ended {formatDisplayDate(r.ended)}</Badge> : canManage ? <Button type="button" size="sm" variant="outline" onClick={() => setEnding({ kind: "authority", id: r.id, title: `Revoke ${r.reference}` })}>Revoke</Button> : null}{canManage && deletionAllowed ? <Button type="button" size="sm" variant="ghost" onClick={() => setRemovingAuthority({ id: r.id, reference: r.reference })}>Remove</Button> : null}</div> },
            ]}
          />
        </>
      ) : null}

      {tab === "groups" && change.error && !group ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
      {tab === "groups" ? (
        v.groups.length ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{v.groups.map((g) => (
          <article key={g.id} className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm">
            <div className="flex items-start justify-between gap-2"><div><h3 className="flex flex-wrap items-center gap-2 font-medium">{g.name}{!g.isActive ? <Badge variant="secondary">Switched off</Badge> : null}</h3>{g.description ? <p className="text-muted-foreground">{g.description}</p> : null}</div>{canManage ? <div className="flex items-center gap-1"><Button type="button" size="sm" variant="outline" onClick={() => setGroup(g)}>Edit</Button><OverflowMenu label={`More for ${g.name}`} items={[{ key: "active", label: g.isActive ? "Switch off" : "Switch on", disabled: change.pending, onSelect: () => change.run(() => setAuthorityGroupActive({ id: g.id, active: !g.isActive })) }, ...(deletionAllowed ? [{ key: "delete", label: "Delete", destructive: true, separatorBefore: true, disabled: change.pending, onSelect: () => void removeGroup(g) }] : [])]} /></div> : null}</div>
            <ul className="space-y-1">{g.members.map((m) => <li key={`${m.positionId}${m.userId}`} className="flex items-center gap-2">{m.name}{m.isChair ? <Badge variant="outline">Chair</Badge> : null}</li>)}</ul>
          </article>
        ))}</div> : <EmptyState icon={Users} title="No groups yet" description="A group or committee can share one stage of a workflow." />
      ) : null}

      <Drawer
        open={draft != null} onOpenChange={(o) => { if (!o) close(); }} width="lg" title="Arrange temporary signing cover"
        description="Signing authority only. No change to position, duties, reporting, pay or system access."
        footer={<><Button type="button" variant="outline" onClick={close}>Cancel</Button><Button type="button" disabled={change.pending || !draft?.fromUserId || !draft.toUserId || !draft.to || !draft.reason.trim() || !draft.actions.length || !draft.requestTypes.length} onClick={() => draft && change.run(() => arrangeCover({ ...draft, scopeId: draft.scopeType === "ORGANIZATION" ? null : draft.scopeId, maxDays: draft.maxDays ? Number(draft.maxDays) : null, maxAmount: draft.maxAmount ? Number(draft.maxAmount) : null, sourceAuthorityId: draft.sourceAuthorityId || null }), close)}>{change.pending ? "Saving…" : "Give signing authority"}</Button></>}
      >
        {draft ? (
          <div className="space-y-4 text-sm" data-testid="cover-form">
            {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <Pick id="cover-from" label="Officer who is away" value={draft.fromUserId} options={v.users.map((u) => ({ id: u.id, name: [u.name, u.title].filter(Boolean).join(", ") }))} onChange={(x) => setDraft({ ...draft, fromUserId: x, sourceAuthorityId: "" })} />
              <Pick id="cover-to" label="Signs for them" value={draft.toUserId} options={v.users.filter((u) => u.id !== draft.fromUserId).map((u) => ({ id: u.id, name: [u.name, u.title].filter(Boolean).join(", ") }))} onChange={(x) => setDraft({ ...draft, toUserId: x })} />
              <Day id="cover-start" label="First day" value={draft.from} onChange={(x) => setDraft({ ...draft, from: x })} />
              <Day id="cover-end" label="Last day" value={draft.to} min={draft.from} onChange={(x) => setDraft({ ...draft, to: x })} />
            </div>
            {(v.held[draft.fromUserId] ?? []).length ? <div><label htmlFor="cover-source" className="block font-medium">Which authority</label><select id="cover-source" className="mt-1.5 w-full" value={draft.sourceAuthorityId} onChange={(e) => { const a = v.held[draft.fromUserId]!.find((x) => x.id === e.target.value); setDraft({ ...draft, sourceAuthorityId: e.target.value, ...(a ? { actions: a.actions, requestTypes: a.requestTypes, maxDays: a.maxDays ? String(a.maxDays) : "", maxAmount: a.maxAmount ? String(a.maxAmount) : "" } : {}) }); }}><option value="">What their position signs</option>{v.held[draft.fromUserId]!.map((a) => <option key={a.id} value={a.id}>{a.reference} · {a.name}</option>)}</select><p className="mt-1 text-xs text-muted-foreground">Cover can never be wider or longer than the authority it comes from.</p></div> : null}
            <Reach contexts={v.contexts} actions={draft.actions} requestTypes={draft.requestTypes} onChange={(x) => setDraft({ ...draft, ...x })} />
            <Scope v={v} scopeType={draft.scopeType} scopeId={draft.scopeId} onChange={(x) => setDraft({ ...draft, ...x })} />
            <Limits maxDays={draft.maxDays} maxAmount={draft.maxAmount} onChange={(x) => setDraft({ ...draft, ...x })} />
            <div><label htmlFor="cover-reason" className="block font-medium">Reason</label><Textarea id="cover-reason" rows={2} className="mt-1.5" value={draft.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} /></div>
            <div><label htmlFor="cover-doc" className="block font-medium">Letter or memo number (optional)</label><Input id="cover-doc" className="mt-1.5" value={draft.documentReference} onChange={(e) => setDraft({ ...draft, documentReference: e.target.value })} /></div>
            <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={draft.allowSubdelegation} onChange={(e) => setDraft({ ...draft, allowSubdelegation: e.target.checked })} /><span>They may pass this on once<span className="block text-xs text-muted-foreground">Normally left off.</span></span></label>
          </div>
        ) : null}
      </Drawer>
      {authority ? <AuthorityDrawer v={v} acting={authority === true ? null : authority} pending={change.pending} error={change.error} onClose={close} onSave={(x) => change.run(() => saveAuthority(x), close)} /> : null}
      {group ? <GroupDrawer v={v} group={group === "new" ? null : group} pending={change.pending} error={change.error} onClose={close} onSave={(x) => change.run(() => saveAuthorityGroup(x), close)} /> : null}
      {ending ? <EndDialog ending={ending} pending={change.pending} error={change.error} onClose={close} onConfirm={(reason, lastDay) => change.run(() => ending.kind === "cover" ? stopCover({ id: ending.id, reason, lastDay }) : ending.kind === "authority" ? endAuthority({ id: ending.id, reason }) : acceptFallback({ id: ending.id, note: reason }), close)} /> : null}
      {confirmDialog}
      <RemoveInErrorDialog
        open={removingAuthority != null}
        onOpenChange={(next) => { if (!next) setRemovingAuthority(null); }}
        title={`Remove ${removingAuthority?.reference ?? "this authority"}?`}
        description="Only for an authority given in error: it is deleted as if it was never given. If it was real, use Revoke so the history stays true. Once anything was signed or covered under it, it can only be revoked."
        onRemove={async (reason) => {
          const result = await removeAuthorityInError({ id: removingAuthority!.id, reason });
          if (result.ok) change.run(async () => result);
          return result;
        }}
      />
    </div>
  );
}

function Pick({ id, label, value, options, onChange }: { id: string; label: string; value: string; options: { id: string; name: string }[]; onChange: (v: string) => void }) {
  return <div><label htmlFor={id} className="block font-medium">{label}</label><select id={id} className="mt-1.5 w-full" value={value} onChange={(e) => onChange(e.target.value)}><option value="">Choose</option>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></div>;
}
function Day({ id, label, value, min, onChange }: { id: string; label: string; value: string; min?: string; onChange: (v: string) => void }) {
  return <div><label htmlFor={id} className="block font-medium">{label}</label><Input id={id} type="date" className="mt-1.5" value={value} min={min} onChange={(e) => onChange(e.target.value)} /></div>;
}
function Reach({ contexts, actions, requestTypes, onChange }: { contexts: AuthorityView["contexts"]; actions: string[]; requestTypes: string[]; onChange: (v: { actions?: string[]; requestTypes?: string[] }) => void }) {
  const flip = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <fieldset><legend className="font-medium">May do</legend><div className="mt-1.5 space-y-1">{HUMAN_ACTIONS.filter((a) => !ONLY_SUBJECT_ACTIONS.has(a)).map((a) => <label key={a} className="flex items-center gap-2"><input type="checkbox" checked={actions.includes(a)} onChange={() => onChange({ actions: flip(actions, a) })} />{ACTION_LABEL[a]}</label>)}</div></fieldset>
      <fieldset><legend className="font-medium">For these requests</legend><div className="mt-1.5 max-h-48 space-y-1 overflow-auto"><label className="flex items-center gap-2"><input type="checkbox" checked={requestTypes.includes("*")} onChange={(e) => onChange({ requestTypes: e.target.checked ? ["*"] : [] })} />Everything</label>{contexts.filter((c) => !["administrative", "secondary", "technical", "functional", "project"].includes(c.code)).map((c) => <label key={c.code} className="flex items-center gap-2"><input type="checkbox" disabled={requestTypes.includes("*")} checked={requestTypes.includes(c.code)} onChange={() => onChange({ requestTypes: flip(requestTypes, c.code) })} />{c.name}</label>)}</div></fieldset>
    </div>
  );
}
function Scope({ v, scopeType, scopeId, onChange }: { v: AuthorityView; scopeType: string; scopeId: string; onChange: (x: { scopeType: string; scopeId: string }) => void }) {
  const list = scopeType === "DEPARTMENT" ? v.departments : scopeType === "LOCATION" ? v.locations : v.people;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div><label htmlFor="scope-type" className="block font-medium">For whom</label><select id="scope-type" className="mt-1.5 w-full" value={scopeType} onChange={(e) => onChange({ scopeType: e.target.value, scopeId: "" })}><option value="ORGANIZATION">Everyone</option><option value="DEPARTMENT">One department</option><option value="LOCATION">One location</option><option value="EMPLOYEE">One employee</option></select></div>
      {scopeType !== "ORGANIZATION" ? <Pick id="scope-id" label="Which one" value={scopeId} options={list} onChange={(x) => onChange({ scopeType, scopeId: x })} /> : null}
    </div>
  );
}
function Limits({ maxDays, maxAmount, onChange }: { maxDays: string; maxAmount: string; onChange: (x: { maxDays?: string; maxAmount?: string }) => void }) {
  return <div className="grid gap-3 sm:grid-cols-2"><div><label htmlFor="max-days" className="block font-medium">Most days per request (optional)</label><Input id="max-days" type="number" min={0.5} step={0.5} className="mt-1.5" value={maxDays} onChange={(e) => onChange({ maxDays: e.target.value })} /></div><div><label htmlFor="max-amount" className="block font-medium">Most money per request (optional)</label><Input id="max-amount" type="number" min={0} step="0.01" className="mt-1.5" value={maxAmount} onChange={(e) => onChange({ maxAmount: e.target.value })} /></div></div>;
}

function AuthorityDrawer({ v, acting, pending, error, onClose, onSave }: { v: AuthorityView; /** For this acting appointment, which sets the holder and the dates. */ acting: ActingRow | null; pending: boolean; error: string | null; onClose: () => void; onSave: (x: Parameters<typeof saveAuthority>[0]) => void }) {
  const [d, set] = useState({ name: acting ? `Acting ${acting.position}` : "", holderType: (acting ? "ACTING" : "POSITION") as "POSITION" | "USER" | "GROUP" | "ACTING", holderId: acting?.id ?? "", actions: ["APPROVE"], requestTypes: ["leave"], scopeType: "ORGANIZATION", scopeId: "", maxDays: "", maxAmount: "", canDelegate: false, from: todayIsoDate(), to: "", reason: "" });
  const holders = d.holderType === "POSITION" ? v.positions : d.holderType === "USER" ? v.users : v.groups.filter((g) => g.isActive);
  return (
    <Drawer open onOpenChange={(o) => { if (!o) onClose(); }} width="lg" title={acting ? `What ${acting.person} may sign` : "Give signing authority"} description={acting ? `While acting ${acting.position}, ${dates(acting.from, acting.to)}. It gives no access to records or pages.` : "This lets the holder sign. It gives no access to records or pages."}
      footer={<><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="button" disabled={pending || !d.name.trim() || !d.holderId || (acting != null && !d.reason.trim())} onClick={() => onSave({ ...d, scopeId: d.scopeType === "ORGANIZATION" ? null : d.scopeId, maxDays: d.maxDays ? Number(d.maxDays) : null, maxAmount: d.maxAmount ? Number(d.maxAmount) : null, to: d.to || null })}>{pending ? "Saving…" : "Give authority"}</Button></>}>
      <div className="space-y-4 text-sm">
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        <div><label htmlFor="auth-name" className="block font-medium">Name</label><Input id="auth-name" className="mt-1.5" placeholder="e.g. Leave approval, Finance" value={d.name} onChange={(e) => set({ ...d, name: e.target.value })} /></div>
        {acting ? null : <div className="grid gap-3 sm:grid-cols-2"><div><label htmlFor="auth-type" className="block font-medium">Held by a</label><select id="auth-type" className="mt-1.5 w-full" value={d.holderType} onChange={(e) => set({ ...d, holderType: e.target.value as typeof d.holderType, holderId: "" })}><option value="POSITION">Position</option><option value="USER">Person</option><option value="GROUP">Group</option></select></div><Pick id="auth-holder" label="Which one" value={d.holderId} options={holders} onChange={(x) => set({ ...d, holderId: x })} /></div>}
        <Reach contexts={v.contexts} actions={d.actions} requestTypes={d.requestTypes} onChange={(x) => set({ ...d, ...x })} />
        <Scope v={v} scopeType={d.scopeType} scopeId={d.scopeId} onChange={(x) => set({ ...d, ...x })} />
        <Limits maxDays={d.maxDays} maxAmount={d.maxAmount} onChange={(x) => set({ ...d, ...x })} />
        {acting ? null : <><div className="grid gap-3 sm:grid-cols-2"><Day id="auth-from" label="First day" value={d.from} onChange={(x) => set({ ...d, from: x })} /><Day id="auth-to" label="Last day (optional)" value={d.to} min={d.from} onChange={(x) => set({ ...d, to: x })} /></div>
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={d.canDelegate} onChange={(e) => set({ ...d, canDelegate: e.target.checked })} /><span>The holder may arrange their own temporary cover</span></label></>}
        <div><label htmlFor="auth-reason" className="block font-medium">Reason</label><Textarea id="auth-reason" rows={2} className="mt-1.5" value={d.reason} onChange={(e) => set({ ...d, reason: e.target.value })} /></div>
      </div>
    </Drawer>
  );
}

function GroupDrawer({ v, group, pending, error, onClose, onSave }: { v: AuthorityView; group: AuthorityView["groups"][number] | null; pending: boolean; error: string | null; onClose: () => void; onSave: (x: Parameters<typeof saveAuthorityGroup>[0]) => void }) {
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const [members, setMembers] = useState<{ positionId: string | null; userId: string | null; isChair: boolean; name: string }[]>(group?.members ?? []);
  return (
    <Drawer open onOpenChange={(o) => { if (!o) onClose(); }} title={group ? `Edit ${group.name}` : "New group"} description="Use positions where you can, so membership follows the post."
      footer={<><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="button" disabled={pending || !name.trim() || !members.length} onClick={() => onSave({ id: group?.id ?? null, name, description, members: members.map(({ positionId, userId, isChair }) => ({ positionId, userId, isChair })) })}>{pending ? "Saving…" : "Save group"}</Button></>}>
      <div className="space-y-4 text-sm">
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        <div><label htmlFor="group-name" className="block font-medium">Name</label><Input id="group-name" className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><label htmlFor="group-about" className="block font-medium">What it is for (optional)</label><Input id="group-about" className="mt-1.5" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        <div><label htmlFor="group-add" className="block font-medium">Add a member</label><select id="group-add" className="mt-1.5 w-full" value="" onChange={(e) => { const [kind, id] = [e.target.value.slice(0, 1), e.target.value.slice(2)]; const found = (kind === "p" ? v.positions : v.users).find((x) => x.id === id); if (found && !members.some((m) => m.positionId === id || m.userId === id)) setMembers([...members, { positionId: kind === "p" ? id : null, userId: kind === "u" ? id : null, isChair: false, name: found.name }]); }}><option value="">Choose</option><optgroup label="Positions">{v.positions.map((p) => <option key={p.id} value={`p:${p.id}`}>{p.name}</option>)}</optgroup><optgroup label="People">{v.users.map((u) => <option key={u.id} value={`u:${u.id}`}>{u.name}</option>)}</optgroup></select></div>
        <ul className="divide-y divide-border rounded-lg border border-border">{members.map((m, i) => <li key={`${m.positionId}${m.userId}`} className="flex items-center gap-3 px-3 py-2"><span className="min-w-0 flex-1">{m.name}</span><label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={m.isChair} onChange={(e) => setMembers(members.map((x, j) => (j === i ? { ...x, isChair: e.target.checked } : x)))} />Chair</label><Button type="button" size="sm" variant="ghost" onClick={() => setMembers(members.filter((_, j) => j !== i))}>Remove</Button></li>)}</ul>
      </div>
    </Drawer>
  );
}

function EndDialog({ ending, pending, error, onClose, onConfirm }: { ending: { kind: "cover" | "authority" | "fallback"; title: string; to?: string | null }; pending: boolean; error: string | null; onClose: () => void; onConfirm: (reason: string, lastDay: string | null) => void }) {
  const [reason, setReason] = useState("");
  const [lastDay, setLastDay] = useState("");
  return (
    <Modal open onOpenChange={(o) => { if (!o) onClose(); }} title={ending.title} description={ending.kind === "fallback" ? "Requests will go to the next officer up while this officer is away." : "Waiting requests are checked again. Signatures already given stay as they are."}
      footer={<><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="button" variant={ending.kind === "fallback" || lastDay ? "default" : "destructive"} disabled={pending || reason.trim().length < 3} onClick={() => onConfirm(reason, lastDay || null)}>{ending.kind === "fallback" ? "Confirm" : lastDay ? "Shorten" : "End now"}</Button></>}>
      <div className="space-y-4 text-sm">
        {error ? <p role="alert" className="text-destructive">{error}</p> : null}
        {ending.kind === "cover" ? <div><label htmlFor="end-day" className="block font-medium">New last day (leave blank to end now)</label><Input id="end-day" type="date" className="mt-1.5" min={todayIsoDate()} max={ending.to ?? undefined} value={lastDay} onChange={(e) => setLastDay(e.target.value)} /></div> : null}
        <div><label htmlFor="end-reason" className="block font-medium">Reason</label><Textarea id="end-reason" rows={2} className="mt-1.5" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      </div>
    </Modal>
  );
}
