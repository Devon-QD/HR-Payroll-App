"use client";

import { useState } from "react";
import { Gauge, MapPin, PackageCheck, Settings2, UserPlus, Wrench, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDisplayDate } from "@/src/lib/format";
import { moveAssetTo } from "@/src/modules/assets/actions/move-asset";
import { AssetAssignForm, AssetReturnForm } from "@/src/modules/assets/components/asset-assign-return-forms";
import { AssetRepair, AssetWindowForm } from "@/src/modules/assets/components/asset-repair";
import { VehicleWindows } from "@/src/modules/assets/components/vehicle-windows";
import type { AssetActionsData } from "@/src/modules/assets/data/get-asset-actions";
import { assetActions, type AssetActionKey } from "@/src/modules/assets/lib/asset-actions";
import { awayText, repairDue } from "@/src/modules/assets/lib/repairs";

export const ASSET_ACTION_ICONS: Record<AssetActionKey, LucideIcon> = { give: UserPlus, back: PackageCheck, move: MapPin, "repair-send": Wrench, "repair-back": Wrench, service: Settings2, odometer: Gauge };
export type AssetWindow = AssetActionKey | "repair-change" | null;

/** Which window is open. It closes by itself once the asset has changed. */
export function useAssetWindow(stamp: string | undefined): [AssetWindow, (window: AssetWindow) => void] {
  const [open, setOpen] = useState<{ stamp: string | undefined; window: AssetWindow }>({ stamp, window: null });
  return [open.stamp === stamp ? open.window : null, (window) => setOpen({ stamp, window })];
}

/** The windows behind the actions, and the repair line where the page shows it. */
export function AssetActionWindows({ data, window, onWindow, returnTo = null, repairLine = false }: { data: AssetActionsData; window: AssetWindow; onWindow: (window: AssetWindow) => void; /** Where to go after giving out or taking back; the asset's page when unset. */ returnTo?: string | null; repairLine?: boolean }) {
  const close = () => onWindow(null);
  const paired = data.pairedCount > 0 ? ` ${data.pairedCount} paired item${data.pairedCount === 1 ? " goes" : "s go"} with it.` : "";
  return (
    <>
      <Dialog open={window === "give" || window === "back" || window === "move"} onOpenChange={(value) => { if (!value) close(); }}>
        {window === "give" && data.options ? (
          <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{data.held ? `Give ${data.assetNumber} to someone else` : `Give out ${data.assetNumber}`}</DialogTitle>
              <DialogDescription>{`${data.held ? "It is taken back from whoever has it now and given to the person or office you choose." : "To a person or an office."}${paired}`}</DialogDescription>
            </DialogHeader>
            <AssetAssignForm assetId={data.assetId} options={data.options} currentEmployeeId={data.employeeId} isAssigned={data.held} condition={data.condition} redirectTo={returnTo} alwaysOpen hideChrome onCancel={close} />
          </DialogContent>
        ) : window === "back" && data.options ? (
          <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{`Take back ${data.assetNumber}`}</DialogTitle>
              <DialogDescription>{`Say where it is going and how it is.${paired}`}</DialogDescription>
            </DialogHeader>
            <AssetReturnForm assetId={data.assetId} locations={data.options.locations} place={data.employeeId ? (data.place?.name ?? null) : null} condition={data.condition} atRepairer={data.atRepairer} redirectTo={returnTo} alwaysOpen hideChrome onCancel={close} />
          </DialogContent>
        ) : window === "move" && data.options ? (
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{`Move ${data.assetNumber}`}</DialogTitle>
              <DialogDescription>{`${data.employeeId ? "Whoever has it keeps it; only the place changes." : data.place ? `It is at ${data.place.name} now.` : "No place is recorded for it yet."}${paired}`}</DialogDescription>
            </DialogHeader>
            <AssetWindowForm action={moveAssetTo} assetId={data.assetId} submit="Move" onClose={close}>
              <label className="grid gap-1.5 text-sm font-medium">
                Where is it going?
                <select name="locationId" required defaultValue="" data-testid="asset-move-place" className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm font-normal">
                  <option value="" disabled>Choose a place</option>
                  {data.options.locations.filter((place) => place.id !== data.place?.id).map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
                </select>
              </label>
            </AssetWindowForm>
          </DialogContent>
        ) : null}
      </Dialog>
      <VehicleWindows data={data} window={window === "service" || window === "odometer" ? window : null} onClose={close} />
      <AssetRepair
        assetId={data.assetId}
        assetNumber={data.assetNumber}
        status={data.status}
        condition={data.condition}
        held={data.held}
        view={data.repair}
        canAct={data.can.repair}
        showsCost={data.showsCost}
        suppliers={data.suppliers}
        today={data.today}
        line={repairLine}
        window={window === "repair-send" ? "send" : window === "repair-back" ? "back" : window === "repair-change" ? "change" : null}
        onWindow={(value) => onWindow(value ? `repair-${value}` : null)}
      />
    </>
  );
}

/** Give out, Take back, Move and Repair as buttons: the register panel and the scan page. */
export function AssetActionButtons({ data, returnTo }: { data: AssetActionsData; returnTo: string }) {
  const [window, setWindow] = useAssetWindow(data.stamp);
  const offered = assetActions(data);
  const { open } = data.repair;
  const due = open ? repairDue(open.dueBackOn, data.today) : null;
  if (!open && offered.length === 0) return null;
  return (
    <div className="flex w-full flex-wrap gap-2" data-testid="asset-actions">
      {open ? (
        <p className="basis-full text-sm" data-testid="asset-away">
          {awayText(open.supplier, formatDisplayDate(open.sentOn))}
          {due ? <span className={due.state === "overdue" ? "font-medium text-destructive" : "text-muted-foreground"}>{` · ${due.label}`}</span> : null}
        </p>
      ) : null}
      {offered.map(({ key, label }, index) => {
        const Icon = ASSET_ACTION_ICONS[key];
        return (
          <Button key={key} type="button" size="sm" variant={index === 0 ? "default" : "outline"} className="min-h-9 flex-1 basis-36" onClick={() => setWindow(key)}>
            <Icon aria-hidden />
            {label}
          </Button>
        );
      })}
      <AssetActionWindows data={data} window={window} onWindow={setWindow} returnTo={returnTo} />
    </div>
  );
}
