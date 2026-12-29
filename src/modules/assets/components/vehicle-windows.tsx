"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatDisplayDate } from "@/src/lib/format";
import { recordOdometer, recordVehicleService } from "@/src/modules/assets/actions/manage-maintenance";
import { AssetWindowForm } from "@/src/modules/assets/components/asset-repair";
import type { AssetActionsData } from "@/src/modules/assets/data/get-asset-actions";
import { kmText, SERVICE_DISTANCES, SERVICE_MONTHS } from "@/src/modules/assets/lib/odometer";

const label = "grid gap-1.5 text-sm font-medium";
const select = "h-9 w-full rounded-md border border-input bg-card px-3 text-sm font-normal";
const withOwn = (usual: readonly number[], own: number) => [...new Set([...usual, own])].sort((a, b) => a - b);
const monthsText = (months: number) => (months === 12 ? "1 year" : months === 1 ? "1 month" : `${months} months`);

/** Record service, and what the odometer reads now. */
export function VehicleWindows({ data, window, onClose }: { data: AssetActionsData; window: "service" | "odometer" | null; onClose: () => void }) {
  const { vehicle } = data;
  if (!vehicle) return null;
  const last = vehicle.km ?? vehicle.start;
  const said = vehicle.km !== null ? `It read ${kmText(vehicle.km)} on ${formatDisplayDate(vehicle.on!)}.` : vehicle.start !== null ? `It read ${kmText(vehicle.start)} when it was recorded.` : "This is its first reading.";
  const reading = (
    <label className={label}>
      Odometer now, in km
      <Input name="km" required inputMode="numeric" autoComplete="off" placeholder={last !== null ? String(last) : undefined} className="font-normal" />
      <span className="text-xs font-normal text-muted-foreground">{said}</span>
    </label>
  );
  return (
    <Dialog open={window !== null} onOpenChange={(value) => { if (!value) onClose(); }}>
      {window === "odometer" ? (
        <DialogContent className="max-w-lg" data-testid="vehicle-window-odometer">
          <DialogHeader>
            <DialogTitle>{`Odometer of ${data.assetNumber}`}</DialogTitle>
            <DialogDescription>This tells the app when its next service is close.</DialogDescription>
          </DialogHeader>
          <AssetWindowForm action={recordOdometer} assetId={data.assetId} submit="Save" onClose={onClose}>
            {reading}
          </AssetWindowForm>
        </DialogContent>
      ) : window === "service" ? (
        <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto" data-testid="vehicle-window-service">
          <DialogHeader>
            <DialogTitle>{`Record service of ${data.assetNumber}`}</DialogTitle>
            <DialogDescription>The next one is due by distance or by time, whichever comes first.</DialogDescription>
          </DialogHeader>
          <AssetWindowForm action={recordVehicleService} assetId={data.assetId} submit="Save" onClose={onClose}>
            {reading}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={label}>
                Next service after
                <select name="everyKm" defaultValue={vehicle.everyKm} className={select}>
                  {withOwn(SERVICE_DISTANCES, vehicle.everyKm).map((km) => <option key={km} value={km}>{kmText(km)}</option>)}
                </select>
              </label>
              <label className={label}>
                Or after
                <select name="everyMonths" defaultValue={vehicle.everyMonths} className={select}>
                  {withOwn(SERVICE_MONTHS, vehicle.everyMonths).map((months) => <option key={months} value={months}>{monthsText(months)}</option>)}
                </select>
              </label>
              <label className={label}>Done on<Input name="performedOn" type="date" required max={data.today} defaultValue={data.today} className="font-normal" /></label>
              {data.showsCost ? <label className={label}>Cost (optional)<Input name="cost" inputMode="decimal" className="font-normal" /></label> : null}
            </div>
            <label className={label}>Done by (optional)<Input name="supplierName" maxLength={160} list="service-suppliers" autoComplete="off" className="font-normal" /></label>
            <datalist id="service-suppliers">{data.suppliers.map((name) => <option key={name} value={name} />)}</datalist>
          </AssetWindowForm>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
