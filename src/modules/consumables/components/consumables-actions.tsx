"use client";

import { useState } from "react";
import { PackageMinus, PackagePlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { OverflowMenu, type OverflowMenuItem } from "@/src/components/overflow-menu";
import {
  AdjustDrawer,
  IssueDrawer,
  ReceiveDrawer,
  type IssueDefaults,
  type ReceiveDefaults,
} from "@/src/modules/consumables/components/stock-drawers";
import type { StockFormOptions } from "@/src/modules/consumables/data/get-consumables";

/**
 * Issue out (primary), Receive, and a ⋮ menu: the same three moves on every
 * consumables page, each opening its drawer filled in for where you are.
 */
export function ConsumablesActions({
  options,
  issue,
  receive,
  adjust,
  menu = [],
  openIssue = false,
}: {
  options: StockFormOptions;
  /** Open the issue form straight away (links from a joining list). */
  openIssue?: boolean;
  issue?: IssueDefaults;
  receive?: ReceiveDefaults;
  adjust?: { itemId?: string; locationId?: string };
  menu?: OverflowMenuItem[];
}) {
  const [adjustOpen, setAdjustOpen] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <ReceiveDrawer
        options={options}
        defaults={receive}
        trigger={
          <Button variant="outline">
            <PackagePlus data-icon="inline-start" />
            Receive
          </Button>
        }
      />
      <IssueDrawer
        options={options}
        defaults={issue}
        defaultOpen={openIssue}
        trigger={
          <Button>
            <PackageMinus data-icon="inline-start" />
            Issue out
          </Button>
        }
      />
      <OverflowMenu
        label="More stock actions"
        items={[
          { key: "adjust", label: "Correct, write off or move stock…", onSelect: () => setAdjustOpen(true) },
          ...menu,
        ]}
      />
      {adjustOpen ? (
        <AdjustControlled options={options} itemId={adjust?.itemId} locationId={adjust?.locationId} onClose={() => setAdjustOpen(false)} />
      ) : null}
    </div>
  );
}

/** The adjust drawer opened from the menu (no trigger button of its own). */
function AdjustControlled({
  options,
  itemId,
  locationId,
  onClose,
}: {
  options: StockFormOptions;
  itemId?: string;
  locationId?: string;
  onClose: () => void;
}) {
  return <AdjustDrawer options={options} itemId={itemId} locationId={locationId} open onOpenChange={(open) => (open ? null : onClose())} />;
}
