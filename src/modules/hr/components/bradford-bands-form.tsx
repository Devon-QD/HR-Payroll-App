"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { useToastAction } from "@/src/lib/use-toast-action";
import { saveBradfordBands, type BradfordBandsState } from "@/src/modules/hr/actions/save-bradford-bands";
import type { BradfordBand } from "@/src/modules/reports/lib/leave-report-math";

const idle: BradfordBandsState = { status: "idle", message: "" };
const VARIANT = { neutral: "secondary", warning: "warning", danger: "destructive" } as const;

export function BradfordBandsForm({ bands, saved }: { bands: BradfordBand[]; saved: boolean }) {
  const router = useRouter();
  const [run, pending] = useToastAction(saveBradfordBands, idle, () => router.refresh());
  const [limits, setLimits] = useState([String(bands[0]?.upTo ?? 49), String(bands[1]?.upTo ?? 124)]);
  const from = [0, Number(limits[0]) + 1, Number(limits[1]) + 1];

  return (
    <form onSubmit={submitKeepingValues(run)} className="space-y-4" data-testid="bradford-bands-form">
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid items-end gap-3 rounded-lg border border-border p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
            <label className="grid gap-1.5 text-sm">
              <span className="text-muted-foreground">Band {i + 1} name</span>
              <Input name={`label${i}`} defaultValue={bands[i]?.label ?? ""} maxLength={40} required disabled={pending} />
            </label>
            <div className="grid gap-1.5 text-sm">
              <span className="text-muted-foreground">Scores</span>
              <span className="flex h-9 items-center gap-2 tabular-nums">
                {Number.isFinite(from[i]) ? from[i] : "…"}
                {i < 2 ? (
                  <>
                    <span className="text-muted-foreground">to</span>
                    <Input
                      name={`upTo${i}`}
                      type="number"
                      min={0}
                      step={1}
                      value={limits[i]}
                      onChange={(event) => {
                        const next = [...limits];
                        next[i] = event.target.value;
                        setLimits(next);
                      }}
                      className="w-24"
                      required
                      disabled={pending}
                    />
                  </>
                ) : (
                  <span className="text-muted-foreground">and above</span>
                )}
              </span>
            </div>
            <Badge variant={VARIANT[(["neutral", "warning", "danger"] as const)[i]!]} className="mb-2">
              {i === 0 ? "Grey" : i === 1 ? "Amber" : "Red"}
            </Badge>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending}>
          Save bands
        </Button>
        {saved ? (
          <Button type="submit" name="reset" value="1" variant="outline" disabled={pending}>
            Back to the starting bands
          </Button>
        ) : null}
      </div>
    </form>
  );
}
