"use client";

import { useRouter } from "next/navigation";
import { Plus, Save, Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { useToastAction, useToastFormAction } from "@/src/lib/use-toast-action";
import {
  addTemplateSources,
  createProfileFromTemplate,
  deletePolicySource,
  linkPolicySource,
  savePolicySource,
  setPolicySourceStatus,
  type PolicySourceState,
} from "@/src/modules/hr/actions/manage-policy-sources";
import type { LinkTarget, PolicySourceRecord } from "@/src/modules/hr/data/get-policy-sources";
import { POLICY_SOURCE_KIND_LABELS, POLICY_SOURCE_KINDS, POLICY_SOURCE_LIMITS, type PolicySourceStatus } from "@/src/modules/hr/lib/policy-source";
import { PROFILE_TEMPLATES } from "@/src/modules/hr/lib/policy-templates";

const idle: PolicySourceState = { status: "idle", message: "" };
const selectClass = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

/** Add or change a source. */
export function PolicySourceForm({ source }: { source?: PolicySourceRecord }) {
  const router = useRouter();
  const [onSubmit, busy] = useToastFormAction(savePolicySource, idle, (result) => (source ? router.refresh() : router.push(`/people/leave/sources/${result.id}`)));
  const field = (name: keyof PolicySourceRecord & string, label: string, type = "text", max: number = POLICY_SOURCE_LIMITS.short) => (
    <label className="grid gap-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <Input name={name} type={type} maxLength={type === "date" ? undefined : max} defaultValue={(source?.[name] as string | null | undefined) ?? ""} disabled={busy} />
    </label>
  );
  return (
    <form onSubmit={onSubmit} className="grid gap-4 md:grid-cols-2" data-testid="policy-source-form">
      {source ? <input type="hidden" name="id" value={source.id} /> : null}
      <label className="grid gap-1.5 text-sm md:col-span-2">
        <span className="text-muted-foreground">Title</span>
        <Input name="title" required minLength={3} maxLength={POLICY_SOURCE_LIMITS.title} defaultValue={source?.title ?? ""} disabled={busy} />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">Kind</span>
        <select name="kind" className={selectClass} defaultValue={source?.kind ?? "CIRCULAR"} disabled={busy}>
          {POLICY_SOURCE_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {POLICY_SOURCE_KIND_LABELS[kind]}
            </option>
          ))}
        </select>
      </label>
      {field("referenceNumber", "Reference number")}
      {field("issuingAuthority", "Issued by")}
      {field("appliesTo", "Staff it is for")}
      {field("issuedOn", "Issued on", "date")}
      {field("effectiveFrom", "Takes effect on", "date")}
      {field("endsOn", "Expired or replaced on", "date")}
      {field("link", "Link to it", "url", POLICY_SOURCE_LIMITS.link)}
      <label className="grid gap-1.5 text-sm md:col-span-2">
        <span className="text-muted-foreground">{source?.fileName ? `Replace the document (${source.fileName})` : "Document (PDF, Word or picture, up to 15 MB)"}</span>
        <Input name="file" type="file" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp" disabled={busy} />
      </label>
      <label className="grid gap-1.5 text-sm md:col-span-2">
        <span className="text-muted-foreground">Notes</span>
        <Textarea name="notes" rows={4} maxLength={POLICY_SOURCE_LIMITS.notes} defaultValue={source?.notes ?? ""} disabled={busy} />
      </label>
      <div className="md:col-span-2">
        <Button type="submit" size="sm" disabled={busy}>
          {source ? <Save /> : <Plus />}
          {source ? "Save" : "Add source"}
        </Button>
      </div>
    </form>
  );
}

/** The starting list: names and links only, all still to be checked. */
export function AddTemplateSourcesButton() {
  const router = useRouter();
  const [run, busy] = useToastAction(addTemplateSources, idle, () => router.refresh());
  return (
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run(new FormData())}>
      Add the Trinidad and Tobago starting list
    </Button>
  );
}

/** Mark as checked, not in force or back to review; archive; delete when unused. */
export function PolicySourceStatusPanel({ source }: { source: PolicySourceRecord }) {
  const router = useRouter();
  const [read, setRead] = useState(false);
  const [confirm, dialog] = useConfirm();
  const [setStatus, saving] = useToastAction(setPolicySourceStatus, idle, () => router.refresh());
  const [remove, removing] = useToastAction(deletePolicySource, idle, () => router.push("/people/leave/sources"));
  const busy = saving || removing;
  const to = (status: PolicySourceStatus | "ARCHIVE" | "RESTORE") => setStatus(form({ id: source.id, status, ...(read ? { read: "on" } : {}) }));
  return (
    <div className="space-y-3">
      {source.status !== "VERIFIED" ? (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={read} disabled={busy} onChange={(event) => setRead(event.target.checked)} />
          I have read the document and confirmed it is current and applies to our staff
        </label>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {source.status !== "VERIFIED" ? (
          <Button type="button" size="sm" disabled={busy || !read} onClick={() => to("VERIFIED")}>
            Mark as checked
          </Button>
        ) : null}
        {source.status !== "NEEDS_REVIEW" ? (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => to("NEEDS_REVIEW")}>
            Needs review again
          </Button>
        ) : null}
        {source.status !== "NOT_IN_FORCE" ? (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => to("NOT_IN_FORCE")}>
            Mark as not in force
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => to(source.isArchived ? "RESTORE" : "ARCHIVE")}>
          {source.isArchived ? "Bring back" : "Archive"}
        </Button>
        {source.uses.length === 0 ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              if (await confirm({ title: `Delete "${source.title}"?`, description: "No leave rule relies on it. Its document is deleted too.", confirmLabel: "Delete", tone: "destructive" })) remove(form({ id: source.id }));
            }}
          >
            <Trash2 />
            Delete
          </Button>
        ) : null}
      </div>
      {dialog}
    </div>
  );
}

/** Say which rule relies on it. */
export function PolicySourceLinkForm({ sourceId, targets }: { sourceId: string; targets: { group: string; options: LinkTarget[] }[] }) {
  const router = useRouter();
  const [onSubmit, busy] = useToastFormAction(linkPolicySource, idle, () => router.refresh());
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3" data-testid="policy-source-link-form">
      <input type="hidden" name="id" value={sourceId} />
      <label className="grid min-w-0 max-w-full gap-1.5 text-sm">
        <span className="text-muted-foreground">Rule that relies on it</span>
        <select name="target" className={`${selectClass} sm:w-72`} required defaultValue="" disabled={busy}>
          <option value="" disabled>
            Choose…
          </option>
          {targets.map((row) => (
            <optgroup key={row.group} label={row.group}>
              {row.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="grid min-w-40 flex-1 gap-1.5 text-sm">
        <span className="text-muted-foreground">Clause or page (optional)</span>
        <Input name="clause" maxLength={POLICY_SOURCE_LIMITS.clause} disabled={busy} />
      </label>
      <Button type="submit" size="sm" variant="outline" disabled={busy}>
        Link
      </Button>
    </form>
  );
}

export function RemoveSourceLinkButton({ sourceId, linkId, name }: { sourceId: string; linkId: string; name: string }) {
  const router = useRouter();
  const [run, busy] = useToastAction(linkPolicySource, idle, () => router.refresh());
  return (
    <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={`Remove ${name}`} onClick={() => run(form({ id: sourceId, removeLinkId: linkId }))}>
      Remove
    </Button>
  );
}

/** Start a draft profile from a template. */
export function ProfileTemplateForm({ taken }: { taken: string[] }) {
  const router = useRouter();
  const free = PROFILE_TEMPLATES.filter((row) => !taken.includes(row.name.toLowerCase()));
  const [key, setKey] = useState(free[0]?.key ?? "");
  const [onSubmit, busy] = useToastFormAction(createProfileFromTemplate, idle, (result) => {
    if (result.id) router.push(`/people/leave/profiles/${result.id}`);
  });
  if (free.length === 0) return null;
  const chosen = free.find((row) => row.key === key) ?? free[0]!;
  return (
    <form onSubmit={onSubmit} className="space-y-2" data-testid="profile-template-form">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid min-w-0 max-w-full gap-1.5 text-sm">
          <span className="text-muted-foreground">Or start from a Trinidad and Tobago template</span>
          <select name="templateKey" className={`${selectClass} sm:w-96`} value={chosen.key} disabled={busy} onChange={(event) => setKey(event.target.value)}>
            {free.map((row) => (
              <option key={row.key} value={row.key}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" size="sm" variant="outline" disabled={busy}>
          Start a draft
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{chosen.summary} It changes nothing for anyone until HR activates it.</p>
    </form>
  );
}
