"use client";

import { useState } from "react";
import { ArrowLeftRight, ChevronDown, PackageCheck, UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AssetAssignForm,
  AssetReturnForm,
} from "@/src/modules/assets/components/asset-assign-return-forms";
import type { AssetFormOptions } from "@/src/modules/assets/data/get-assets";

/**
 * The register panel's main action: the asset page's own assign / transfer
 * and return forms, in dialogs, coming back to the same list afterwards.
 */
export function AssetPreviewCustodyActions({
  assetId,
  options,
  assignedEmployeeId,
  isAssigned,
  pairedChildCount,
  returnTo,
  place,
}: {
  assetId: string;
  options: AssetFormOptions;
  assignedEmployeeId: string | null;
  isAssigned: boolean;
  pairedChildCount: number;
  /** Where it is recorded when a person has it. */
  place: string | null;
  /** The register URL (filters, page and this asset) to land on afterwards. */
  returnTo: string;
}) {
  const [assignOpen, setAssignOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);

  return (
    <>
      {isAssigned ? (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button type="button" size="sm" className="flex-1" data-testid="asset-preview-return-or-move" />}>
            <ArrowLeftRight aria-hidden />
            Return or move
            <ChevronDown aria-hidden className="ml-auto size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem onClick={() => setAssignOpen(true)}>
              <ArrowLeftRight aria-hidden />
              Move to someone else
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setReturnOpen(true)}>
              <PackageCheck aria-hidden />
              Return to stock
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <Button type="button" size="sm" className="flex-1" onClick={() => setAssignOpen(true)}>
          <UserPlus aria-hidden />
          Assign
        </Button>
      )}

      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{isAssigned ? "Transfer asset" : "Assign asset"}</DialogTitle>
            <DialogDescription>
              {isAssigned
                ? "Move custody to another employee or office."
                : "Issue this asset to an employee or place it at an office."}
            </DialogDescription>
          </DialogHeader>
          <AssetAssignForm
            assetId={assetId}
            options={options}
            currentEmployeeId={assignedEmployeeId}
            isAssigned={isAssigned}
            pairedChildCount={pairedChildCount}
            redirectTo={returnTo}
            alwaysOpen
            hideChrome
            onCancel={() => setAssignOpen(false)}
          />
        </DialogContent>
      </Dialog>

      {isAssigned ? (
        <Dialog open={returnOpen} onOpenChange={setReturnOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Return asset</DialogTitle>
              <DialogDescription>Say when it came back, where it is going and how it is.</DialogDescription>
            </DialogHeader>
            <AssetReturnForm
              assetId={assetId}
              locations={options.locations}
              place={place}
              redirectTo={returnTo}
              alwaysOpen
              hideChrome
              onCancel={() => setReturnOpen(false)}
            />
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
