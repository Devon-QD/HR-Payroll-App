"use client";

import { Button } from "@/components/ui/button";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import { afterChecks } from "@/src/lib/use-keep-values-form-action";
import { closeOrderLine } from "@/src/modules/inventory/actions/manage-orders";
import { useInventoryAction } from "@/src/modules/inventory/components/use-inventory-action";

/** "The rest isn't coming" on one line of an order, or put it back. */
export function CloseOrderLine({ lineId, name, closed }: { lineId: string; name: string; closed: boolean }) {
  const [, formAction, pending] = useInventoryAction(closeOrderLine);
  const confirm = useConfirmSubmit();
  return (
    <form
      onSubmit={
        closed
          ? formAction
          : afterChecks(confirm.handler({ title: `The rest of ${name} isn't coming?`, description: "It comes off what is on order, so you can order it again. You can undo this.", confirmLabel: "Take it off" }), formAction)
      }
    >
      {confirm.dialog}
      <input type="hidden" name="lineId" value={lineId} />
      <input type="hidden" name="closed" value={closed ? "0" : "1"} />
      <Button type="submit" size="sm" variant="ghost" className="max-md:h-10" disabled={pending} aria-label={closed ? `${name} is still coming` : `The rest of ${name} isn't coming`}>
        {closed ? "It is still coming" : "Rest isn't coming"}
      </Button>
    </form>
  );
}
