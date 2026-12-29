"use client";

import { useActionState, useState } from "react";
import { ScanBarcode } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { findForPlaceCheck, savePlaceCheck, type FoundAsset, type SightingState } from "@/src/modules/assets/actions/asset-sightings";

export type PlaceCheckAsset = { id: string; label: string; assetNumber: string; codes: string[]; detail: string };
const IDLE: SightingState = { status: "idle", message: "" };

/** Tick or scan what is there. What is left unticked stays "not seen"; nothing is marked as lost. */
export function PlaceCheckForm({ locationId, placeName, assets }: { locationId: string; placeName: string; assets: PlaceCheckAsset[] }) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [extras, setExtras] = useState<FoundAsset[]>([]);
  const [move, setMove] = useState<ReadonlySet<string>>(new Set());
  const [code, setCode] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [state, formAction, pending] = useActionState(async (previous: SightingState, formData: FormData) => {
    const result = await savePlaceCheck(previous, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success") {
      toast.success(result.message);
      setExtras([]);
      setMove(new Set());
    }
    return result;
  }, IDLE);
  const done = state.status === "success";
  const missing = assets.filter((asset) => !ticked.has(asset.id));

  const toggle = (set: ReadonlySet<string>, id: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  };

  async function scan() {
    const q = code.trim().toLowerCase();
    if (!q || looking) return;
    setNote(null);
    const here = assets.find((asset) => asset.codes.some((c) => c.toLowerCase() === q));
    if (here) {
      setTicked((cur) => toggle(cur, here.id, true));
      setNote(`Ticked ${here.label} (${here.assetNumber}).`);
      setCode("");
      return;
    }
    if (extras.some((asset) => asset.assetNumber.toLowerCase() === q)) return setCode("");
    setLooking(true);
    const found = await findForPlaceCheck(code).catch(() => null);
    setLooking(false);
    const listed = found ? assets.find((asset) => asset.id === found.id) : undefined;
    if (listed) {
      setTicked((cur) => toggle(cur, listed.id, true));
      setNote(`Ticked ${listed.label} (${listed.assetNumber}).`);
    } else if (!found) setNote(`No asset you can see has "${code.trim()}".`);
    else if (found.outOfUse) setNote(`${found.assetNumber} is recorded as no longer used. Open its page to put it back in use.`);
    else if (!extras.some((asset) => asset.id === found.id)) {
      setExtras((cur) => [found, ...cur]);
      if (!found.holder) setMove((cur) => toggle(cur, found.id, true));
    }
    setCode("");
  }

  return (
    <form action={formAction} className="space-y-4" data-testid="place-check">
      <input type="hidden" name="locationId" value={locationId} />
      {[...ticked].map((id) => (
        <input key={id} type="hidden" name="seen" value={id} />
      ))}
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <ScanBarcode className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" aria-hidden />
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              void scan();
            }}
            className="h-10 pl-9"
            aria-label="Scan or type a tag or asset number"
            placeholder="Scan or type a tag"
            autoComplete="off"
          />
        </div>
        <Button type="button" variant="outline" className="h-10" onClick={() => void scan()} disabled={looking}>
          {looking ? "Looking…" : "Tick"}
        </Button>
      </div>
      {note ? <p className="text-sm text-muted-foreground" role="status">{note}</p> : null}

      {extras.length ? (
        <section className="space-y-2" data-testid="place-check-extras">
          <h2 className="text-sm font-semibold">Found here, recorded somewhere else</h2>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {extras.map((asset) => (
              <li key={asset.id} className="px-4 py-3">
                <input type="hidden" name="seen" value={asset.id} />
                <span className="block font-medium">{asset.label}</span>
                <span className="block text-xs text-muted-foreground">
                  {[asset.assetNumber, asset.place ? `recorded at ${asset.place}` : "no place recorded"].join(" · ")}
                </span>
                {asset.holder ? (
                  <span className="mt-1 block text-xs text-muted-foreground">{`${asset.holder} has it, so its recorded place stays.`}</span>
                ) : (
                  <label className="mt-2 flex min-h-10 items-center gap-2 text-sm">
                    <input type="checkbox" name="move" value={asset.id} checked={move.has(asset.id)} onChange={(e) => setMove((cur) => toggle(cur, asset.id, e.target.checked))} />
                    {`Record it at ${placeName} from now on`}
                  </label>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {assets.length ? (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {assets.map((asset) => (
            <li key={asset.id}>
              <label className={cn("flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2", ticked.has(asset.id) && "bg-success-bg/40")} data-testid="place-check-item">
                <input type="checkbox" className="size-5 shrink-0" checked={ticked.has(asset.id)} onChange={(e) => setTicked((cur) => toggle(cur, asset.id, e.target.checked))} />
                <span className="min-w-0">
                  <span className="block font-medium break-words">{asset.label}</span>
                  <span className="block text-xs text-muted-foreground">{[asset.assetNumber, asset.detail].filter(Boolean).join(" · ")}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Nothing is recorded here. Scan what you find.</p>
      )}

      {state.status === "error" ? <p className="text-sm text-destructive" role="alert">{state.message}</p> : null}
      {done && missing.length ? (
        <p className="rounded-xl border border-warning/40 bg-warning-bg px-4 py-3 text-sm text-warning-ink" role="status" data-testid="place-check-missing">
          {`Not seen: ${missing.slice(0, 8).map((asset) => asset.assetNumber).join(", ")}${missing.length > 8 ? ` and ${missing.length - 8} more` : ""}. Nothing about them was changed.`}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || ticked.size + extras.length === 0}>
          {pending ? "Saving…" : "Save what I saw"}
        </Button>
        <span className="text-sm text-muted-foreground" aria-live="polite">{`${ticked.size} of ${assets.length} seen${extras.length ? `, ${extras.length} extra` : ""}`}</span>
      </div>
    </form>
  );
}
