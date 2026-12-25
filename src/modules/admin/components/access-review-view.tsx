"use client";

import Link from "next/link";
import { useEffect } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { type AccessReviewFormState, recordAccessReview } from "@/src/modules/admin/actions/record-access-review";
import type { AccessReviewData } from "@/src/modules/admin/data/get-access-review";
import { FLAG_LABELS } from "@/src/modules/admin/lib/access-review";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: AccessReviewFormState = { status: "idle", message: "" };

export function AccessReviewView({ data, canRecord }: { data: AccessReviewData; canRecord: boolean }) {
  const [state, action, pending] = useKeepValuesFormAction(recordAccessReview, idle, { resetOnSuccess: true });
  useEffect(() => {
    if (state.status === "success") toast.success(state.message);
    else if (state.status === "error") toast.error(state.message);
  }, [state]);
  const flagged = data.rows.filter((row) => row.flags.length > 0);
  const privileged = data.rows.filter((row) => row.privileged).length;

  return (
    <div className="flex flex-col gap-3.5" data-testid="access-review">
      <CalmCard title="This review">
        <div className="flex flex-col gap-3 text-sm">
          <p>
            <b>{data.rows.length}</b> active accounts · <b>{privileged}</b> with privileged access ·{" "}
            <b>{flagged.length}</b> flagged
          </p>
          <p className="text-muted-foreground">
            {data.lastReview
              ? `Last reviewed ${formatDisplayDate(data.lastReview.at)}${data.lastReview.by ? ` by ${data.lastReview.by}` : ""}.`
              : "No access review has been recorded yet."}{" "}
            {data.due ? <span className="font-medium text-foreground">A review is due.</span> : "The next is due 90 days after the last."}
          </p>
          {canRecord ? (
            <form onSubmit={action} className="flex flex-col gap-2 sm:max-w-xl">
              <Textarea
                name="note"
                rows={2}
                aria-label="Review note"
                placeholder={
                  flagged.length
                    ? "Say what you did about the flagged accounts, or why they're fine"
                    : "Optional note"
                }
              />
              <div>
                <Button type="submit" disabled={pending}>
                  {pending ? "Recording…" : "Record this review"}
                </Button>
              </div>
            </form>
          ) : (
            <p className="text-xs text-muted-foreground">Recording a review needs the role-management permission.</p>
          )}
        </div>
      </CalmCard>

      <CalmCard title="Accounts">
        <ul className="flex flex-col divide-y" data-testid="access-review-rows">
          {data.rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Link href={`/administration/access/users/${row.id}`} className="font-medium hover:underline">
                    {row.name}
                  </Link>
                  {row.privileged ? <Badge variant="secondary">Privileged</Badge> : null}
                  {row.privileged ? (
                    <Badge variant={row.mfaActive ? "outline" : "destructive"}>
                      {row.mfaActive ? "Two-step on" : "No two-step"}
                    </Badge>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground">
                  {row.roles.map((role) => (role.expired ? `${role.name} (ended)` : role.name)).join(", ") || "No roles"} ·{" "}
                  {row.lastLoginAt ? `last signed in ${formatDisplayDate(row.lastLoginAt)}` : "never signed in"}
                </p>
                {row.flags.length ? (
                  <ul className="text-xs text-destructive">
                    {row.flags.map((flag) => (
                      <li key={flag}>{FLAG_LABELS[flag]}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </CalmCard>
    </div>
  );
}
