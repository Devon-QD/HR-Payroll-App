"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeftRight, Link2, Link2Off, Plus, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import {
  addLinkAction,
  removeLinkAction,
  searchLinkTargetsAction,
  searchLinkableReferencesAction,
  type LinkState,
} from "@/src/modules/registry/actions/registry-link-actions";
import { AREA, CONTROL, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import { LINK_RELATIONS, LINK_RELATION_LABELS } from "@/src/modules/registry/lib/registry-rules";

const IDLE: LinkState = { status: "idle", message: "" };

export type LinkRowView = {
  linkId: string;
  direction: "out" | "in";
  relationLabel: string;
  typeLabel: string;
  label: string | null;
  secondary: string | null;
  href: string | null;
  note: string | null;
  canUnlink: boolean;
};

export type Hit = { id: string; label: string; secondary: string | null };

/** Debounced search; results are dropped if the query changed meanwhile. */
export function useSearch(run: (query: string) => Promise<Hit[]>, query: string, key: string) {
  const [result, setResult] = useState<{ for: string; hits: Hit[] }>({ for: "", hits: [] });
  const wanted = query.trim().length < 2 ? "" : `${key}\u0000${query}`;
  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const rows = await run(query).catch(() => [] as Hit[]);
      if (!cancelled) setResult({ for: wanted, hits: rows });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `run` is a new closure each render; the query and key decide when to search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);
  if (!wanted) return { hits: [] as Hit[], busy: false };
  return result.for === wanted ? { hits: result.hits, busy: false } : { hits: [] as Hit[], busy: true };
}

function RelationAndNote() {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={LABEL}>
        Relationship
        <select name="relation" className={CONTROL} defaultValue="RELATES_TO">
          {LINK_RELATIONS.map((relation) => (
            <option key={relation} value={relation}>
              {LINK_RELATION_LABELS[relation]}
            </option>
          ))}
        </select>
      </label>
      <label className={LABEL}>
        Note <span className="font-normal text-muted-foreground">(optional)</span>
        <Input name="note" maxLength={500} className="mt-1.5" autoComplete="off" />
      </label>
    </div>
  );
}

export function HitList({ hits, chosen, onChoose, busy, empty }: { hits: Hit[]; chosen: string; onChoose: (id: string) => void; busy: boolean; empty: string }) {
  if (busy && hits.length === 0) return <p className="text-sm text-muted-foreground">Searching…</p>;
  if (hits.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="max-h-60 divide-y overflow-y-auto rounded-lg border" role="listbox">
      {hits.map((hit) => (
        <li key={hit.id}>
          <label className="flex cursor-pointer items-start gap-2 px-3 py-2 text-sm has-[:checked]:bg-primary/5">
            <input type="radio" name="_pick" value={hit.id} checked={chosen === hit.id} onChange={() => onChoose(hit.id)} className="mt-1" />
            <span className="min-w-0">
              <span className="block truncate font-medium">{hit.label}</span>
              {hit.secondary ? <span className="block truncate text-xs text-muted-foreground">{hit.secondary}</span> : null}
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}

function UnlinkDialog({ linkId, label, returnTo }: { linkId: string; label: string; returnTo: string }) {
  const [open, setOpen] = useState(false);
  const [state, run, pending] = useToastAction(removeLinkAction, IDLE, (result) => {
    if (result.status === "success") setOpen(false);
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)} aria-label={`Remove the link to ${label}`}>
        <Link2Off />
        Unlink
      </Button>
      <DialogContent showCloseButton={!pending} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Remove the link to {label}?</DialogTitle>
          <DialogDescription>The link stops showing on both records. Who removed it, and why, stays in the history.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submitKeepingValues(run)} className="space-y-4">
          <input type="hidden" name="linkId" value={linkId} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <label className={LABEL}>
            Reason
            <Textarea name="reason" className={AREA} rows={2} required minLength={5} maxLength={1000} />
          </label>
          {state.status === "error" ? (
            <p role="alert" className="text-sm text-destructive">
              {state.message}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Removing…" : "Remove link"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function LinkRows({ rows, returnTo, empty }: { rows: LinkRowView[]; returnTo: string; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y rounded-lg border" data-testid="registry-links">
      {rows.map((row) => (
        <li key={row.linkId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
          <Badge variant="outline" className="shrink-0">
            {row.direction === "in" ? <ArrowLeftRight className="size-3" aria-hidden /> : <Link2 className="size-3" aria-hidden />}
            {row.relationLabel}
          </Badge>
          <span className="text-xs text-muted-foreground">{row.typeLabel}</span>
          <span className="min-w-0 flex-1">
            {row.label ? (
              row.href ? (
                <Link href={row.href} className="font-medium text-primary hover:underline">
                  {row.label}
                </Link>
              ) : (
                <span className="font-medium">{row.label}</span>
              )
            ) : (
              <span className="text-muted-foreground">A record you do not have access to</span>
            )}
            {row.secondary ? <span className="ml-2 text-xs text-muted-foreground">{row.secondary}</span> : null}
            {row.note ? <span className="block text-xs text-muted-foreground">{row.note}</span> : null}
          </span>
          {row.canUnlink ? <UnlinkDialog linkId={row.linkId} label={row.label ?? row.typeLabel} returnTo={returnTo} /> : null}
        </li>
      ))}
    </ul>
  );
}

/** "Related records" on a reference page. */
export function RelatedRecordsPanel({
  recordId,
  rows,
  canLink,
  targetTypes,
}: {
  recordId: string;
  rows: LinkRowView[];
  canLink: boolean;
  targetTypes: { value: string; label: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState(targetTypes[0]?.value ?? "REGISTRY_RECORD");
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState("");
  const { hits, busy } = useSearch((q) => searchLinkTargetsAction(type, q), query, type);
  const [state, run, pending] = useToastAction(addLinkAction, IDLE, (result) => {
    if (result.status === "success") {
      setOpen(false);
      setQuery("");
      setChosen("");
    }
  });
  const returnTo = `/registry/${recordId}`;
  return (
    <div className="space-y-3">
      <LinkRows rows={rows} returnTo={returnTo} empty="Not linked to anything yet." />
      {canLink ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>
            <Plus />
            Link to…
          </Button>
          <DialogContent showCloseButton={!pending} className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Link this reference</DialogTitle>
              <DialogDescription>Link it to the people, assets, pay runs or other references it concerns.</DialogDescription>
            </DialogHeader>
            <form onSubmit={submitKeepingValues(run)} className="space-y-4">
              <input type="hidden" name="recordId" value={recordId} />
              <input type="hidden" name="targetId" value={chosen} />
              <input type="hidden" name="returnTo" value={returnTo} />
              <label className={LABEL}>
                What to link
                <select
                  name="targetType"
                  className={CONTROL}
                  value={type}
                  onChange={(event) => {
                    setType(event.target.value);
                    setChosen("");
                  }}
                >
                  {targetTypes.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={LABEL}>
                Find it
                <span className="relative mt-1.5 block">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Input value={query} onChange={(event) => setQuery(event.target.value)} className="pl-9" placeholder="Name, number or code" autoComplete="off" />
                </span>
                <span className={HINT}>Type at least two characters.</span>
              </label>
              <HitList hits={hits} chosen={chosen} onChoose={setChosen} busy={busy} empty={query.trim().length < 2 ? "" : "Nothing found."} />
              <RelationAndNote />
              {state.status === "error" ? (
                <p role="alert" className="text-sm text-destructive">
                  {state.message}
                </p>
              ) : null}
              <DialogFooter>
                <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
                <Button type="submit" disabled={pending || !chosen}>
                  {pending ? "Linking…" : "Link"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

/** Client part of the References card on module pages. */
export function ModuleReferencesPanel({
  targetType,
  targetId,
  targetLabel,
  returnTo,
  rows,
  canLink,
  generateHref,
}: {
  targetType: string;
  targetId: string;
  targetLabel: string;
  returnTo: string;
  rows: LinkRowView[];
  canLink: boolean;
  generateHref: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState("");
  const { hits, busy } = useSearch(
    async (q) => (await searchLinkableReferencesAction(q)).map((row) => ({ id: row.id, label: row.reference, secondary: row.subject })),
    query,
    "references",
  );
  const [state, run, pending] = useToastAction(addLinkAction, IDLE, (result) => {
    if (result.status === "success") {
      setOpen(false);
      setQuery("");
      setChosen("");
    }
  });
  return (
    <div className="space-y-3" data-testid="module-references">
      <LinkRows rows={rows} returnTo={returnTo} empty="No Registry references are linked yet." />
      {canLink || generateHref ? (
        <div className="flex flex-wrap gap-2">
          {generateHref ? (
            <Button nativeButton={false} size="sm" variant="secondary" render={<Link href={generateHref} />}>
              <Plus />
              Generate reference
            </Button>
          ) : null}
          {canLink ? (
            <Dialog open={open} onOpenChange={setOpen}>
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
                <Link2 />
                Link existing
              </Button>
              <DialogContent showCloseButton={!pending} className="sm:max-w-lg">
                <DialogHeader>
                  <DialogTitle>Link a reference to {targetLabel}</DialogTitle>
                  <DialogDescription>Find the reference by its number or subject.</DialogDescription>
                </DialogHeader>
                <form onSubmit={submitKeepingValues(run)} className="space-y-4">
                  <input type="hidden" name="recordId" value={chosen} />
                  <input type="hidden" name="targetType" value={targetType} />
                  <input type="hidden" name="targetId" value={targetId} />
                  <input type="hidden" name="returnTo" value={returnTo} />
                  <label className={LABEL}>
                    Reference
                    <span className="relative mt-1.5 block">
                      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                      <Input value={query} onChange={(event) => setQuery(event.target.value)} className="pl-9" placeholder="e.g. BN/2026/014 or a subject" autoComplete="off" />
                    </span>
                  </label>
                  <HitList hits={hits} chosen={chosen} onChoose={setChosen} busy={busy} empty={query.trim().length < 2 ? "" : "No references found."} />
                  <RelationAndNote />
                  {state.status === "error" ? (
                    <p role="alert" className="text-sm text-destructive">
                      {state.message}
                    </p>
                  ) : null}
                  <DialogFooter>
                    <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
                    <Button type="submit" disabled={pending || !chosen}>
                      {pending ? "Linking…" : "Link"}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
