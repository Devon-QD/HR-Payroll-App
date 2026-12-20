"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { Textarea } from "@/components/ui/textarea";
import Link from "@/src/components/app/link";
import { checkSerialBatch } from "@/src/modules/assets/actions/check-asset-identifiers";
import type { SerialBatchMatch } from "@/src/modules/assets/data/find-identifier-matches";
import { batchSerialProblems, parseSerialLines } from "@/src/modules/assets/lib/serial-lines";

/**
 * The serial numbers of a batch, one per line: typed, pasted from a
 * spreadsheet column or scanned. Counts them as you go, flags a serial
 * entered twice, and asks the register which are already there or waiting
 * for review, so a batch is right before it is sent.
 */
export function SerialLinesField({
  name,
  label,
  required,
  max,
  placeholder,
  hint,
  otherSerials = [],
  expectedCount,
  draftId,
  onSerialsChange,
  testId,
}: {
  name: string;
  label: string;
  required?: boolean;
  max: number;
  placeholder: string;
  hint?: string;
  /** The other list in the batch (paired accessories), so a serial in both is caught. */
  otherSerials?: string[];
  /** Paired accessories: as many as the main list. */
  expectedCount?: number;
  draftId?: string;
  onSerialsChange?: (serials: string[]) => void;
  testId: string;
}) {
  const [raw, setRaw] = useState("");
  const serials = useMemo(() => parseSerialLines(raw), [raw]);
  const problems = useMemo(
    () => batchSerialProblems([...otherSerials, ...serials]).filter((p) => serials.includes(p.serial)),
    [serials, otherSerials],
  );
  const [onFile, setOnFile] = useState<SerialBatchMatch[]>([]);
  const [checking, setChecking] = useState(false);
  const asked = useRef(0);

  useEffect(() => {
    onSerialsChange?.(serials);
  }, [serials, onSerialsChange]);

  // Ask the register a moment after typing stops.
  useEffect(() => {
    const ask = ++asked.current;
    if (serials.length === 0) return;
    const timer = window.setTimeout(async () => {
      setChecking(true);
      try {
        const found = await checkSerialBatch({ serials, draftId });
        if (ask === asked.current) setOnFile(found);
      } catch {
        if (ask === asked.current) setOnFile([]);
      } finally {
        if (ask === asked.current) setChecking(false);
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [serials, draftId]);

  const over = serials.length > max;
  const countOff = expectedCount !== undefined && serials.length > 0 && serials.length !== expectedCount;
  // Answers for serials since removed are not shown.
  const shownOnFile = onFile.filter((m) => serials.includes(m.serial));
  const trouble = problems.length + shownOnFile.length;

  return (
    <label className="grid gap-1.5 text-sm md:col-span-2">
      <span className="flex items-baseline justify-between gap-3">
        <span className="font-medium">{label}</span>
        <span className={`text-xs tabular-nums ${over || countOff ? "text-warning-ink" : "text-muted-foreground"}`} data-testid={`${testId}-count`}>
          {serials.length === 1 ? "1 serial" : `${serials.length} serials`}
          {expectedCount !== undefined ? ` of ${expectedCount}` : ""}
        </span>
      </span>
      <Textarea
        name={name}
        required={required}
        rows={8}
        value={raw}
        placeholder={placeholder}
        onChange={(event) => setRaw(event.target.value)}
        className="font-mono"
        data-testid={testId}
      />
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
      {over ? <span className="text-xs text-warning-ink">Up to {max} at a time: send the rest as a second batch.</span> : null}
      {checking && serials.length > 0 ? <span className="text-xs text-muted-foreground">Checking the register…</span> : null}
      {trouble > 0 ? (
        <span role="status" className="grid gap-0.5 rounded-md bg-warning/10 px-3 py-2 text-xs text-warning-ink" data-testid={`${testId}-problems`}>
          <span className="font-medium">{trouble === 1 ? "1 serial needs a look" : `${trouble} serials need a look`}</span>
          {problems.map((p, index) => (
            <span key={`p${index}`}>{p.message}</span>
          ))}
          {shownOnFile.map((m, index) => (
            <span key={`f${index}`}>
              {m.message}
              {m.assetId ? (
                <>
                  {" "}
                  <Link href={`/assets/${m.assetId}`} className="underline" target="_blank">
                    Open it
                  </Link>
                </>
              ) : null}
            </span>
          ))}
          <span className="text-muted-foreground">Spaces, dashes and capitals are ignored when comparing.</span>
        </span>
      ) : null}
    </label>
  );
}
