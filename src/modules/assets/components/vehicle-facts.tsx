import { formatDisplayDate } from "@/src/lib/format";
import type { VehicleView } from "@/src/modules/assets/data/get-odometer";
import { kmText } from "@/src/modules/assets/lib/odometer";

/** A vehicle's two lines beside who has it and where: how far it has gone, and when service is due. */
export function vehicleFacts(vehicle: VehicleView): { label: string; value: React.ReactNode; testId: string }[] {
  const { km, on, start, next } = vehicle;
  return [
    { label: "Odometer", testId: "vehicle-odometer", value: km !== null ? `${kmText(km)}, ${formatDisplayDate(on!)}` : start !== null ? `${kmText(start)} when recorded` : "No reading yet" },
    {
      label: "Next service",
      testId: "vehicle-service",
      value: next ? (
        <span title={`${next.km !== null ? `At ${kmText(next.km)} or on ` : "On "}${formatDisplayDate(next.on)}, whichever comes first`} className={next.state === "overdue" ? "text-destructive" : next.state === "soon" ? "text-warning-ink" : undefined}>
          {next.label}
        </span>
      ) : (
        "Not set"
      ),
    },
  ];
}
