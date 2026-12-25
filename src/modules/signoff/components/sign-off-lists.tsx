"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BellRing, CheckCircle2, FileText, ScrollText, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatDisplayDate } from "@/src/lib/format";
import { useToastAction } from "@/src/lib/use-toast-action";
import { signEmploymentContract } from "@/src/modules/hr/actions/manage-employment-contract-lifecycle";
import { deletePolicy, remindPolicySigners, setPolicyArchived, type SignOffFormState } from "@/src/modules/signoff/actions/manage-policies";
import { SignDialog } from "@/src/modules/signoff/components/sign-dialog";
import type { ContractToSign, PolicySummary, SignedItem, WaitingItem } from "@/src/modules/signoff/data/get-sign-off";
import { askLabel, doneLabel, MODE_LABEL } from "@/src/modules/signoff/lib/policy-modes";
import { CONTRACT_AGREEMENT, ORG_AGREEMENT, SIGN_OFF_STATE_LABEL, signedPercent } from "@/src/modules/signoff/lib/sign-off";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const idle: SignOffFormState = { status: "idle", message: "" };
export const STATE_BADGE = { signed: "success", checking: "warning", waiting: "secondary", overdue: "destructive" } as const;

function KindIcon({ kind }: { kind: "policy" | "contract" }) {
  const Icon = kind === "policy" ? ScrollText : FileText;
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
      <Icon className="size-4" aria-hidden />
    </span>
  );
}

/** Things waiting for the viewer's signature. Contracts open the sign dialog in place. */
export function WaitingList({
  items,
  expectedName,
  openContractId,
}: {
  items: WaitingItem[];
  expectedName: string;
  openContractId: string | null;
}) {
  if (!items.length) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="sign-off-nothing-waiting">
        <CheckCircle2 className="size-4 text-success" aria-hidden />
        Nothing waiting for you.
      </p>
    );
  }
  return (
    <ul className="divide-y divide-border rounded-lg border border-border" data-testid="sign-off-waiting">
      {items.map((item) => (
        <li key={`${item.kind}-${item.id}`} className="flex flex-wrap items-center gap-3 px-3 py-3">
          <KindIcon kind={item.kind} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-heading">{item.title}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {item.detail}
              {item.signBy ? ` · by ${formatDisplayDate(item.signBy)}` : ""}
            </span>
          </span>
          <Badge variant={STATE_BADGE[item.state]}>{item.asked ? "Question asked" : item.optional ? "Optional" : SIGN_OFF_STATE_LABEL[item.state]}</Badge>
          {item.kind === "policy" ? (
            <Button nativeButton={false} size="sm" render={<Link href={item.href} />}>
              {askLabel(item.mode)}
            </Button>
          ) : (
            <SignDialog
              title="Sign your employment contract"
              subject={item.title}
              documentHref={item.documentHref}
              agreement={CONTRACT_AGREEMENT}
              expectedName={expectedName}
              fields={{ contractId: item.id, party: "employee" }}
              action={signEmploymentContract}
              defaultOpen={openContractId === item.id}
              trigger={
                <Button type="button" size="sm" data-testid="sign-contract">
                  Read and sign
                </Button>
              }
            />
          )}
        </li>
      ))}
    </ul>
  );
}

export function SignedList({ items }: { items: SignedItem[] }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">Nothing here yet.</p>;
  return (
    <ul className="divide-y divide-border rounded-lg border border-border" data-testid="sign-off-signed">
      {items.map((item) => (
        <li key={`${item.kind}-${item.id}-${item.signedAt}`}>
          <Link href={item.href} className="flex flex-wrap items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted/50">
            <KindIcon kind={item.kind} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-heading">{item.title}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {item.detail} · {item.mode === "SIGN" ? `signed “${item.signedName}” on` : `${doneLabel(item.mode).toLowerCase()} on`} {formatDisplayDate(item.signedAt)}
              </span>
            </span>
            <Badge variant={item.checking ? "warning" : "success"}>{item.checking ? "To be checked" : doneLabel(item.mode)}</Badge>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Progress({ signed, total }: { signed: number; total: number }) {
  const percent = signedPercent(signed, total);
  return (
    <span className="flex min-w-40 items-center gap-2" aria-label={`${signed} of ${total} done`}>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
      </span>
      <span className="text-xs tabular-nums text-muted-foreground">
        {signed}/{total}
      </span>
    </span>
  );
}

/** HR: every policy with its sign-off progress. */
export function PolicyList({ policies }: { policies: PolicySummary[] }) {
  if (!policies.length) {
    return (
      <p className="text-sm text-muted-foreground">
        No policies yet. Use New policy to upload one (for example the staff handbook or code of conduct) and choose who it is for.
      </p>
    );
  }
  return (
    <ul className="divide-y divide-border rounded-lg border border-border" data-testid="sign-off-policies">
      {policies.map((policy) => (
        <li key={policy.id}>
          <Link
            href={`/announcements/policies/${policy.id}`}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3 transition-colors hover:bg-muted/50"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-heading">
                {policy.title}
                {policy.status === "ARCHIVED" ? <span className="font-normal text-muted-foreground"> · archived</span> : null}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {MODE_LABEL[policy.mode]} · version {policy.version} · {policy.audience}
                {policy.required ? "" : " · optional"}
                {policy.signBy ? ` · by ${formatDisplayDate(policy.signBy)}` : ""}
              </span>
            </span>
            {policy.questions ? <Badge variant="warning">{policy.questions} {policy.questions === 1 ? "question" : "questions"}</Badge> : null}
            {policy.checking ? <Badge variant="warning">{policy.checking} to check</Badge> : null}
            {policy.overdue ? <Badge variant="destructive">{policy.overdue} overdue</Badge> : null}
            {policy.mode === "INFO" ? null : <Progress signed={policy.signed} total={policy.total} />}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** HR: contracts still waiting for the employee or the organisation. */
export function ContractsToSign({ contracts, signerName }: { contracts: ContractToSign[]; signerName: string }) {
  if (!contracts.length) return <p className="text-sm text-muted-foreground">No contracts are waiting for a signature.</p>;
  return (
    <ul className="divide-y divide-border rounded-lg border border-border" data-testid="sign-off-contracts">
      {contracts.map((contract) => (
        <li key={contract.id} className="flex flex-wrap items-center gap-3 px-3 py-3">
          <KindIcon kind="contract" />
          <span className="min-w-0 flex-1">
            <Link
              href={`/people/employees/${contract.employeeId}/contracts/${contract.id}`}
              className="block text-sm font-medium text-heading hover:underline"
            >
              {contract.employeeName} · {contract.jobTitle}
            </Link>
            <span className="block text-xs text-muted-foreground">
              Employee {contract.employeeSignedAt ? `signed ${formatDisplayDate(contract.employeeSignedAt)}` : "not signed yet"} · Organisation{" "}
              {contract.orgSignedAt ? `signed ${formatDisplayDate(contract.orgSignedAt)}` : "not signed yet"}
            </span>
          </span>
          {!contract.orgSignedAt ? (
            <SignDialog
              title="Sign for the organisation"
              subject={`${contract.employeeName} · ${contract.jobTitle}${contract.contractNumber ? ` · ${contract.contractNumber}` : ""}`}
              documentHref={contract.hasDocument ? `/people/employees/${contract.employeeId}/contracts/${contract.id}/document` : null}
              agreement={ORG_AGREEMENT}
              expectedName={signerName}
              fields={{ contractId: contract.id, party: "org" }}
              action={signEmploymentContract}
              trigger={
                <Button type="button" size="sm" variant="outline">
                  Sign for organisation
                </Button>
              }
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** HR: remind people still to do it, archive or restore. */
export function PolicyAdminButtons({ policyId, archived, waiting }: { policyId: string; archived: boolean; waiting: number }) {
  const router = useRouter();
  const [remind, reminding] = useToastAction(remindPolicySigners, idle, () => router.refresh());
  const [archive, archiving] = useToastAction(setPolicyArchived, idle, () => router.refresh());
  return (
    <div className="flex flex-wrap gap-2">
      {!archived && waiting > 0 ? (
        <form onSubmit={submitKeepingValues(remind)}>
          <input type="hidden" name="id" value={policyId} />
          <Button type="submit" variant="outline" size="sm" disabled={reminding} data-testid="remind-signers">
            <BellRing />
            {reminding ? "Sending…" : `Remind ${waiting} waiting`}
          </Button>
        </form>
      ) : null}
      <form onSubmit={submitKeepingValues(archive)}>
        <input type="hidden" name="id" value={policyId} />
        <input type="hidden" name="archive" value={archived ? "no" : "yes"} />
        <Button type="submit" variant="ghost" size="sm" disabled={archiving}>
          {archived ? "Restore" : "Archive"}
        </Button>
      </form>
    </div>
  );
}

/** HR: delete a policy made in error (asks for the reason first). */
export function DeletePolicyButton({ policyId, title, signed }: { policyId: string; title: string; signed: number }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [run, pending] = useToastAction(deletePolicy, idle, () => router.push("/announcements?view=policies"));
  if (!asking) {
    return (
      <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setAsking(true)} data-testid="delete-policy">
        <Trash2 />
        Delete policy
      </Button>
    );
  }
  return (
    <form onSubmit={submitKeepingValues(run)} className="w-full space-y-2 rounded-lg border border-destructive/40 p-3" data-testid="delete-policy-form">
      <input type="hidden" name="id" value={policyId} />
      <label className="block text-sm font-medium">
        Why delete {title}?
        <Textarea name="reason" required minLength={3} rows={2} className="mt-1.5" placeholder="e.g. Uploaded the wrong document" />
        <span className="mt-1 block text-xs font-normal text-muted-foreground">
          It disappears from Policies and nobody is asked to do it.
          {signed ? ` The ${signed} ${signed === 1 ? "record" : "records"} already given ${signed === 1 ? "is" : "are"} kept in the audit trail.` : ""} To keep it listed but stop asking, use Archive instead.
        </span>
      </label>
      <div className="flex gap-2">
        <Button type="submit" variant="destructive" size="sm" disabled={pending}>
          {pending ? "Deleting…" : "Delete policy"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setAsking(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
