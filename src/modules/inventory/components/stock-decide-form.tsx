"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, PackageMinus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { FieldLabel } from "@/src/components/ui/field";
import { decideStockRequest, issueStockRequest } from "@/src/modules/inventory/actions/manage-requests";
import { useInventoryAction } from "@/src/modules/inventory/components/use-inventory-action";

/** Approve or decline a stock request that has no workflow, in the decision panel. */
export function StockDecideForm({ requestId, onDone }: { requestId: string; /** After a save, with how it went. */ onDone: (word: string) => void }) {
  const [note, setNote] = useState("");
  const [state, run, pending] = useInventoryAction(async (previous, form) => {
    const result = await decideStockRequest(previous, form);
    if (result.status === "success") onDone(form.get("decision") === "approve" ? "stock request approved" : "stock request declined");
    return result;
  });
  return (
    <form onSubmit={run} className="space-y-3" data-testid="home-stock-decision">
      <input type="hidden" name="requestId" value={requestId} />
      <div>
        <FieldLabel htmlFor="stock-decision-note">Note</FieldLabel>
        <Textarea
          id="stock-decision-note"
          name="note"
          rows={2}
          maxLength={500}
          className="mt-1.5"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          aria-describedby="stock-decision-note-hint"
        />
        <p id="stock-decision-note-hint" className="mt-1 text-xs text-muted-foreground">
          Needed if you decline. The person sees it.
        </p>
      </div>
      {state.status === "error" ? <p role="alert" className="text-sm text-destructive">{state.message}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="decision" value="approve" data-option="1" disabled={pending}>
          <Check aria-hidden />
          Approve
        </Button>
        <Button type="submit" name="decision" value="decline" variant="outline" data-option="2" disabled={pending || !note.trim()}>
          <X aria-hidden />
          Decline
        </Button>
      </div>
    </form>
  );
}

/** Give out what is held for an approved request: one movement, the same action as on its page. */
export function StockGiveOutForm({ requestId, anythingHeld, href, onDone }: { requestId: string; anythingHeld: boolean; href: string; onDone: (word: string) => void }) {
  const [state, run, pending] = useInventoryAction(async (previous, form) => {
    const result = await issueStockRequest(previous, form);
    if (result.status === "success") onDone("stock given out");
    return result;
  });
  if (!anythingHeld) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="stock-give-out-nothing-held">
        Nothing is held for this request yet, so there is nothing to give out.{" "}
        <Link href={href} className="text-primary underline-offset-4 hover:underline">
          Open the request
        </Link>{" "}
        to hold what has come in.
      </p>
    );
  }
  return (
    <form onSubmit={run} className="space-y-3" data-testid="stock-give-out">
      <input type="hidden" name="requestId" value={requestId} />
      <p className="text-sm text-muted-foreground">What is held is given out in one movement. Anything still waiting stays open.</p>
      {state.status === "error" ? <p role="alert" className="text-sm text-destructive">{state.message}</p> : null}
      <Button type="submit" disabled={pending}>
        <PackageMinus aria-hidden />
        {pending ? "Working…" : "Give out"}
      </Button>
    </form>
  );
}
