"use client";

import { useActionState, useState } from "react";
import { Check, Printer, Send, X } from "lucide-react";
import { toast } from "sonner";

import { todayIsoDate } from "@/src/lib/today";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  cancelOrder,
  decideOrder,
  markOrderPlaced,
  type OrderFormState,
} from "@/src/modules/consumables/actions/manage-orders";

const initial: OrderFormState = { status: "idle", message: "" };

function useOrderAction(action: (s: OrderFormState, f: FormData) => Promise<OrderFormState>, onDone?: () => void) {
  return useActionState(async (prev: OrderFormState, formData: FormData) => {
    const result = await action(prev, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success") {
      toast.success(result.message);
      onDone?.();
    }
    return result;
  }, initial);
}

/** Approve / not approve, for someone other than the person who asked. */
export function DecideOrderForm({ orderId }: { orderId: string }) {
  const [rejecting, setRejecting] = useState(false);
  const [, formAction, pending] = useOrderAction(decideOrder, () => setRejecting(false));
  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="orderId" value={orderId} />
      {rejecting ? (
        <Textarea name="note" rows={2} required placeholder="Why not? The person who asked will see this." autoFocus />
      ) : (
        <Input name="note" placeholder="Note (optional)" />
      )}
      <div className="flex flex-wrap gap-2">
        {rejecting ? (
          <>
            <Button type="submit" name="decision" value="reject" variant="destructive" disabled={pending}>
              <X data-icon="inline-start" />
              Not approved
            </Button>
            <Button type="button" variant="ghost" onClick={() => setRejecting(false)}>
              Back
            </Button>
          </>
        ) : (
          <>
            <Button type="submit" name="decision" value="approve" variant="success" disabled={pending}>
              <Check data-icon="inline-start" />
              Approve
            </Button>
            <Button type="button" variant="outline" onClick={() => setRejecting(true)}>
              Not approved…
            </Button>
          </>
        )}
      </div>
    </form>
  );
}

function addDaysIso(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Sent to the supplier, with the date it should arrive. */
export function PlaceOrderForm({ orderId, expectedOn, defaultLeadDays, label = "Mark as sent to supplier" }: { orderId: string; expectedOn: string | null; defaultLeadDays: number | null; label?: string }) {
  const [, formAction, pending] = useOrderAction(markOrderPlaced);
  const fallback = defaultLeadDays ? addDaysIso(todayIsoDate(), defaultLeadDays) : "";
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="orderId" value={orderId} />
      <div>
        <label htmlFor={`expected-${orderId}`} className="mb-1 block text-[0.8125rem] font-medium">
          Expected delivery
        </label>
        <Input id={`expected-${orderId}`} name="expectedOn" type="date" defaultValue={expectedOn ?? fallback} className="w-44" />
      </div>
      <Button type="submit" disabled={pending}>
        <Send data-icon="inline-start" />
        {label}
      </Button>
    </form>
  );
}

export function CancelOrderForm({ orderId, partlyReceived }: { orderId: string; partlyReceived: boolean }) {
  const [open, setOpen] = useState(false);
  const [, formAction, pending] = useOrderAction(cancelOrder, () => setOpen(false));
  if (!open) {
    return (
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
        {partlyReceived ? "Close: the rest is not coming" : "Cancel order"}
      </Button>
    );
  }
  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="orderId" value={orderId} />
      <Input name="note" placeholder="Reason (optional)" autoFocus />
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="destructive" disabled={pending}>
          {partlyReceived ? "Close order" : "Cancel order"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Keep it
        </Button>
      </div>
    </form>
  );
}

export function PrintOrderButton() {
  return (
    <Button type="button" variant="outline" onClick={() => window.print()}>
      <Printer data-icon="inline-start" />
      Print
    </Button>
  );
}
