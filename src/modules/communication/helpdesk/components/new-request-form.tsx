"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Briefcase, Lock, Package, Send, Wallet } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { createHelpRequest, type DeskFormState } from "@/src/modules/communication/helpdesk/actions/help-desk-actions";
import {
  categoriesFor,
  type DeskCode,
  DESKS,
  TICKET_BODY_MAX,
  TICKET_SUBJECT_MAX,
} from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import { notifyInboxChanged } from "@/src/modules/communication/inbox/hooks/use-inbox-badge";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: DeskFormState = { status: "idle", message: "" };

const DESK_ICON: Record<DeskCode, typeof Briefcase> = { HR: Briefcase, ACCOUNTS: Wallet, ASSETS: Package };

const cardClass =
  "flex w-full cursor-pointer items-start gap-3 rounded-xl border bg-card p-3.5 text-left transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-[var(--focus-ring)]";

/**
 * Contact HR / Accounts / Assets: desk → category → subject and message.
 * Confidential categories let the requester choose the handler (lead or
 * backup) — useful when the concern involves one of them.
 */
export function NewRequestForm({
  initialDesk,
  initialCategory,
  confidentialHandlers,
  targets,
}: {
  initialDesk: DeskCode;
  /** Preselected category code (e.g. from "Raise a grievance"). */
  initialCategory?: string | null;
  /** Ordered: lead first. Empty = confidential categories unavailable. */
  confidentialHandlers: { id: string; name: string }[];
  /** category → "Reply within 1 working day · resolved within 3". */
  targets: Record<string, string>;
}) {
  const router = useRouter();
  const [desk, setDesk] = useState<DeskCode>(initialDesk);
  const categories = categoriesFor(desk).filter((c) => !c.confidential || confidentialHandlers.length > 0);
  const [category, setCategory] = useState<string>(
    categories.some((c) => c.code === initialCategory) ? initialCategory! : (categories[0]?.code ?? ""),
  );
  const [state, action, pending] = useKeepValuesFormAction(createHelpRequest, idle);
  const selected = categories.find((c) => c.code === category) ?? null;

  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success" && state.id) {
      toast.success(state.message);
      notifyInboxChanged();
      router.push(`/messages/r/${state.id}`);
    }
  }, [state, router]);

  return (
    <form onSubmit={action} className="space-y-6" data-testid="new-request-form">
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-heading">Who do you need?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {DESKS.map((d) => {
            const Icon = DESK_ICON[d.code];
            const active = d.code === desk;
            return (
              <label key={d.code} className={cn(cardClass, active ? "border-primary bg-tint" : "border-border hover:bg-muted/60")}>
                <input
                  type="radio"
                  name="desk"
                  value={d.code}
                  checked={active}
                  onChange={() => {
                    setDesk(d.code);
                    setCategory(categoriesFor(d.code)[0]?.code ?? "");
                  }}
                  className="sr-only"
                />
                <Icon className={cn("mt-0.5 size-5 shrink-0", active ? "text-primary" : "text-muted-foreground")} aria-hidden />
                <span>
                  <span className="block text-sm font-semibold text-foreground">{d.short}</span>
                  <span className="block text-xs text-muted-foreground">{d.description}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-heading">What is it about?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {categories.map((c) => {
            const active = c.code === category;
            return (
              <label
                key={c.code}
                className={cn(
                  cardClass,
                  active ? (c.confidential ? "border-destructive/50 bg-destructive-bg" : "border-primary bg-tint") : "border-border hover:bg-muted/60",
                )}
              >
                <input
                  type="radio"
                  name="category"
                  value={c.code}
                  checked={active}
                  onChange={() => setCategory(c.code)}
                  className="mt-1 size-4 accent-[var(--primary)]"
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                    {c.confidential ? <Lock className="size-3.5 text-destructive" aria-hidden /> : null}
                    {c.label}
                  </span>
                  <span className="block text-xs text-muted-foreground">{c.hint}</span>
                  {targets[c.code] ? <span className="mt-0.5 block text-xs text-muted-foreground">{targets[c.code]}</span> : null}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {desk === "ACCOUNTS" ? (
        <p className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm" data-testid="expense-claim-hint">
          Claiming money you spent for work?{" "}
          <Link href="/me/expenses?new=claim" className="font-medium text-primary hover:underline">
            Make an expense claim
          </Link>{" "}
          instead: it goes to your approver and is paid with your salary.
        </p>
      ) : null}

      {selected?.confidential ? (
        <div className="space-y-2 rounded-xl border border-destructive/30 bg-destructive-bg p-4" data-testid="confidential-notice">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-destructive">
            <Lock className="size-4" aria-hidden />
            Confidential
          </p>
          <p className="text-sm text-foreground">
            Only you and the person you choose below can see this request. It never appears in shared queues, reports or
            email, and administrators cannot open it.
          </p>
          <label htmlFor="handlerUserId" className="block pt-1 text-sm font-medium text-foreground">
            Who should handle it?
          </label>
          <select
            id="handlerUserId"
            name="handlerUserId"
            defaultValue={confidentialHandlers[0]?.id}
            className="h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground sm:max-w-sm"
          >
            {confidentialHandlers.map((h, i) => (
              <option key={h.id} value={h.id}>
                {h.name}
                {i === 0 ? " (HR lead)" : i === 1 ? " (backup)" : ""}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">If your concern involves one of them, choose the other.</p>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="subject" className="text-sm font-semibold text-heading">
          Subject
        </label>
        <Input id="subject" name="subject" required maxLength={TICKET_SUBJECT_MAX} placeholder="e.g. Employment letter for my bank" />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="body" className="text-sm font-semibold text-heading">
          Message
        </label>
        <Textarea id="body" name="body" required rows={6} maxLength={TICKET_BODY_MAX} placeholder="What do you need? Add any details that help." />
        <p className="text-xs text-muted-foreground">Attachments are not available yet. Do not include bank or ID numbers.</p>
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending || !category}>
          <Send />
          {pending ? "Sending…" : "Send request"}
        </Button>
      </div>
    </form>
  );
}
