"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import Link from "@/src/components/app/link";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { approveDraftPayRun, type PayRunFormState } from "@/src/modules/payroll/actions/manage-pay-run";

const initialState: PayRunFormState = { status: "idle", message: "" };

/** The approver's decision, under everything there is to look at. */
export function PayRunApproveForm({ payRunId, toExplain, preparedBy }: {
  payRunId: string;
  /** Net pay changes big enough to need a note. */
  toExplain: number;
  preparedBy: string | null;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useKeepValuesFormAction(approveDraftPayRun, initialState);
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success") {
      toast.success(state.message);
      router.push(`/payroll/runs/${payRunId}`);
    }
  }, [state, router, payRunId]);

  return (
    <form onSubmit={formAction} className="grid gap-4">
      <input type="hidden" name="payRunId" value={payRunId} />
      <p className="text-sm text-muted-foreground">
        Approving calculates everyone once more and locks the paysheet. Another payroll officer then posts it.
      </p>
      <label className="grid gap-1.5 text-sm" htmlFor="approvalNote">
        <span className="font-medium">
          {toExplain > 0 ? `Why ${toExplain === 1 ? "is 1 person's pay" : `are ${toExplain} people's pay`} so different? (needed)` : "Note (optional)"}
        </span>
        <Textarea
          id="approvalNote"
          name="approvalNote"
          rows={3}
          required={toExplain > 0}
          placeholder={toExplain > 0 ? "For example: overtime in the last week of the month." : "Anything worth remembering about this run."}
        />
      </label>
      {state.status === "error" ? <p role="alert" className="text-sm text-destructive">{state.message}</p> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="success" disabled={pending || state.status === "success"}>
          <CircleCheck />
          {pending ? "Calculating and approving…" : "Approve paysheet"}
        </Button>
        <Button nativeButton={false} variant="outline" render={<Link href={`/payroll/runs/${payRunId}`} />}>
          Not now
        </Button>
        <p className="text-sm text-muted-foreground">
          Something wrong? Don&apos;t approve it. Tell {preparedBy ?? "whoever prepared it"} what to fix.
        </p>
      </div>
    </form>
  );
}
