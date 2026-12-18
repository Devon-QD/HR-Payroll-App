"use client";

import { useState } from "react";
import { Pencil, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { SupplierForm, type SupplierRow } from "@/src/modules/consumables/components/setup-forms";

/** Add or edit a supplier in a side drawer. */
export function SupplierDrawer({ supplier }: { supplier?: SupplierRow }) {
  const [open, setOpen] = useState(false);
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      title={supplier ? `Edit ${supplier.name}` : "Add a supplier"}
      trigger={
        supplier ? (
          <Button size="xs" variant="ghost" aria-label={`Edit ${supplier.name}`}>
            <Pencil />
          </Button>
        ) : (
          <Button>
            <Plus data-icon="inline-start" />
            Add supplier
          </Button>
        )
      }
    >
      {open ? <SupplierForm supplier={supplier} onDone={() => setOpen(false)} /> : null}
    </Drawer>
  );
}
