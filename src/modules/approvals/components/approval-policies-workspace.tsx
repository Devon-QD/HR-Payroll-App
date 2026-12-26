"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertOctagon, AlertTriangle, Info, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { formatDisplayDate } from "@/src/lib/format";
import { EDITABLE_PROCESSES } from "@/src/modules/approvals/lib/editable-policies";
import { ApprovalRoute } from "@/src/modules/approvals/components/approval-route";
import {
  filterPolicies,
  POLICY_STATUS_LABEL,
  sequenceText,
  type HealthFinding,
  type PolicySummary,
  type PolicyView,
} from "@/src/modules/approvals/lib/policy-model";

/** Routes that can be edited, versioned and tested (phase 2). */
const EDITABLE_KEYS = new Set(EDITABLE_PROCESSES.map((p) => p.key));
const SELECT = "h-9 rounded-lg border border-input bg-card px-2.5 text-sm";
const MODULES = ["Leave", "People", "Expenses", "Payroll", "Sign-off", "Registry"] as const;
const SEVERITY_ICON = { critical: AlertOctagon, warning: AlertTriangle, info: Info } as const;
const SEVERITY_CLASS = { critical: "text-destructive", warning: "text-warning-ink", info: "text-muted-foreground" } as const;

function Findings({ findings, onOpen }: { findings: HealthFinding[]; onOpen: (key: string) => void }) {
  if (!findings.length) return <p className="text-sm text-muted-foreground">No problems found.</p>;
  return (
    <ul className="divide-y divide-border rounded-lg border border-border" data-testid="approval-health">
      {findings.map((f) => {
        const Icon = SEVERITY_ICON[f.severity];
        return (
          <li key={f.id} className="flex flex-wrap items-start gap-3 px-3 py-2.5">
            <Icon className={cn("mt-0.5 size-4 shrink-0", SEVERITY_CLASS[f.severity])} aria-label={f.severity} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-heading">{f.title}</span>
              <span className="block text-xs text-muted-foreground">{f.detail}</span>
            </span>
            <span className="flex gap-2">
              {f.policyKey ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => onOpen(f.policyKey!)}>
                  View route
                </Button>
              ) : null}
              {f.fixHref ? (
                <Button nativeButton={false} variant="outline" size="sm" render={<Link href={f.fixHref} />}>
                  {f.fixLabel ?? "Fix"}
                </Button>
              ) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function PolicyPanel({ policy, findings }: { policy: PolicyView; findings: HealthFinding[] }) {
  const mine = findings.filter((f) => f.policyKey === policy.key);
  return (
    <div className="space-y-5" data-testid="approval-policy-panel">
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Starts when</dt>
          <dd className="font-medium text-heading">{policy.trigger}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Applies to</dt>
          <dd className="font-medium text-heading">{policy.appliesTo}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Set up</dt>
          <dd className="font-medium text-heading">{policy.source === "CONFIGURED" ? "Configured by your organisation" : "Built into the app"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Waiting now</dt>
          <dd className="font-medium text-heading">
            {policy.pending}
            {policy.oldestPendingAt ? <span className="font-normal text-muted-foreground"> · oldest {formatDisplayDate(policy.oldestPendingAt)}</span> : null}
          </dd>
        </div>
      </dl>
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-heading">Route</h3>
        <ApprovalRoute steps={policy.steps} />
      </section>
      {policy.rules.length ? (
        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-heading">Rules that always apply</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {policy.rules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {mine.length ? (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-heading">Needs attention</h3>
          <Findings findings={mine} onOpen={() => undefined} />
        </section>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {policy.decidedInStudio
          ? "Changed in Workflow Studio (link below)."
          : EDITABLE_KEYS.has(policy.key)
          ? "Use Edit route to change it, test it with a person and keep every version."
          : policy.editHref
            ? "Changed where it is set up today (link below)."
            : "Fixed in the app today; making it editable comes in a later phase."}
        {policy.lastChangedAt ? ` Last changed ${formatDisplayDate(policy.lastChangedAt)}.` : ""}
      </p>
    </div>
  );
}

/** Directory, detail panel and health list (read-only, phase 1). */
export function ApprovalPoliciesWorkspace({ policies, findings, summary }: { policies: PolicyView[]; findings: HealthFinding[]; summary: PolicySummary }) {
  const [query, setQuery] = useState("");
  const [module, setModule] = useState("");
  const [source, setSource] = useState("");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const shown = filterPolicies(policies, { query, module, source });
  const open = policies.find((p) => p.key === openKey) ?? null;
  const flagged = new Set(findings.filter((f) => f.severity !== "info").map((f) => f.policyKey));

  return (
    <div className="space-y-6">
      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm" data-testid="approval-summary">
        {[
          ["Processes", summary.total],
          ["Configured", summary.configured],
          ["Built in", summary.builtIn],
          ["Need attention", summary.needingAttention],
          ["Waiting now", summary.pending],
        ].map(([label, value]) => (
          <div key={label} className="flex items-baseline gap-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums text-heading">{value}</dd>
          </div>
        ))}
      </dl>

      <section className="space-y-3" aria-labelledby="approval-attention">
        <h2 id="approval-attention" className="text-[0.9375rem] font-semibold text-heading">
          Needs attention{findings.length ? ` · ${findings.length}` : ""}
        </h2>
        <Findings findings={findings} onOpen={setOpenKey} />
      </section>

      <section className="space-y-3" aria-labelledby="approval-directory">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="approval-directory" className="text-[0.9375rem] font-semibold text-heading">
            Policies
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <span className="sr-only">Search policies</span>
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="h-9 w-52 pl-8" />
            </label>
            <select aria-label="Module" value={module} onChange={(e) => setModule(e.target.value)} className={SELECT}>
              <option value="">All modules</option>
              {MODULES.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
            <select aria-label="Set up" value={source} onChange={(e) => setSource(e.target.value)} className={SELECT}>
              <option value="">Configured and built in</option>
              <option value="CONFIGURED">Configured</option>
              <option value="BUILT_IN">Built in</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="phone-cards w-full text-sm" data-testid="approval-policies">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Policy</th>
                <th className="px-3 py-2 font-medium">Module</th>
                <th className="px-3 py-2 font-medium">Route</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 text-right font-medium">Waiting</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.map((p) => (
                <tr key={p.key} className="cursor-pointer hover:bg-muted/40" onClick={() => setOpenKey(p.key)}>
                  <td className="px-3 py-2.5">
                    <button type="button" className="text-left font-medium text-heading hover:underline" onClick={() => setOpenKey(p.key)}>
                      {p.name}
                    </button>
                    {flagged.has(p.key) ? <AlertTriangle className="ml-1.5 inline size-3.5 text-warning-ink" aria-label="Needs attention" /> : null}
                    <span className="block text-xs text-muted-foreground">{p.source === "CONFIGURED" ? "Configured" : "Built in"}</span>
                  </td>
                  <td data-label="Module" className="px-3 py-2.5 text-muted-foreground">{p.module}</td>
                  <td data-label="Route" className="px-3 py-2.5">{sequenceText(p.steps)}</td>
                  <td data-label="Status" className="px-3 py-2.5">
                    <Badge variant={p.status === "ACTIVE" ? "success" : "secondary"}>{POLICY_STATUS_LABEL[p.status]}</Badge>
                  </td>
                  <td data-label="Waiting" className="px-3 py-2.5 text-right tabular-nums">{p.pending || "—"}</td>
                </tr>
              ))}
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                    No policies match.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <Drawer
        open={open !== null}
        onOpenChange={(value) => (value ? undefined : setOpenKey(null))}
        title={open?.name ?? ""}
        description={open ? `${open.module} · ${sequenceText(open.steps)}` : undefined}
        footer={
          open && EDITABLE_KEYS.has(open.key) && !open.decidedInStudio ? (
            <Button nativeButton={false} render={<Link href={`/settings/approvals/${open.key.replace(":", "-")}`} />} data-testid="edit-policy-route">
              Edit route
            </Button>
          ) : open?.editHref ? (
            <Button nativeButton={false} variant="outline" render={<Link href={open.editHref} />}>
              Open {open.editLabel}
            </Button>
          ) : undefined
        }
      >
        {open ? <PolicyPanel policy={open} findings={findings} /> : null}
      </Drawer>
    </div>
  );
}
