"use client";

import { useRouter } from "next/navigation";
import { Scale } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useToastFormAction } from "@/src/lib/use-toast-action";
import { openCaseFromRequest, type CaseFormState } from "@/src/modules/cases/actions/manage-cases";
import { CATEGORIES_BY_TYPE } from "@/src/modules/cases/lib/case-rules";

const idle: CaseFormState = { status: "idle", message: "" };

/** HR: turn this confidential grievance request into a formal grievance case. */
export function OpenCaseFromRequest({ ticketId }: { ticketId: string }) {
  const router = useRouter();
  const [run, pending] = useToastFormAction(openCaseFromRequest, idle, (result) => {
    if (result.id) router.push(`/cases/${result.id}`);
  });
  return (
    <form onSubmit={run} className="space-y-2" data-testid="open-case-from-request">
      <input type="hidden" name="ticketId" value={ticketId} />
      <p className="text-xs text-muted-foreground">
        If this needs a formal process (investigation, hearing, outcome and appeal), open it as a grievance case. The request links to it.
      </p>
      <label className="block text-xs font-medium text-muted-foreground">
        Category
        <select name="category" defaultValue="Other" className="mt-1 h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm">
          {CATEGORIES_BY_TYPE.GRIEVANCE.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        <Scale />
        {pending ? "Opening…" : "Open as formal grievance"}
      </Button>
    </form>
  );
}
