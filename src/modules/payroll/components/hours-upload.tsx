"use client";

import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { CalmCard } from "@/src/components/record/detail";
import { readHoursUpload, saveHoursFile, type HoursUploadRead } from "@/src/modules/payroll/actions/upload-hours";
import type { UploadRowStatus } from "@/src/modules/payroll/services/hours-upload";

const STATUS: Record<UploadRowStatus, { label: string; tone: "success" | "secondary" | "warning" | "destructive" }> = {
  ready: { label: "Will save", tone: "success" },
  unchanged: { label: "No change", tone: "secondary" },
  skipped: { label: "Left as is", tone: "warning" },
  problem: { label: "Fix first", tone: "destructive" },
};

/** Payroll → Hours: fill in the month's spreadsheet and upload it. */
export function HoursUpload({ periodKey, monthName }: { periodKey: string; monthName: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [read, setRead] = useState<HoursUploadRead | null>(null);
  const [submit, setSubmit] = useState(true);
  const [confirmLong, setConfirmLong] = useState(false);
  const [reading, setReading] = useState(false);

  const reset = () => {
    setRead(null);
    setConfirmLong(false);
    setError(null);
    if (input.current) input.current.value = "";
  };

  const check = read?.check;
  return (
    <CalmCard icon={FileSpreadsheet} title="Upload hours from a spreadsheet" headingLevel={3}>
      <div className="space-y-3" data-testid="hours-upload">
        <p className="text-sm text-muted-foreground">
          Get the {monthName} spreadsheet: one row per person, one column per day, with any hours already entered. Fill it in and upload it here.
          A file with Employee number, Date and Hours columns works too. You see what it will do before anything is saved.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <a href={`/payroll/hours/template?month=${periodKey}`} download className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="hours-template">
            <Download /> Get the {monthName} spreadsheet
          </a>
          <input
            ref={input}
            type="file"
            accept=".xlsx,.csv"
            aria-label="Spreadsheet of hours"
            data-testid="hours-file"
            className="text-sm file:mr-3 file:rounded-md file:border file:bg-card file:px-3 file:py-1.5 file:text-sm"
            disabled={busy}
            onChange={(event) => {
              const picked = event.target.files?.[0];
              if (!picked) return;
              setRead(null);
              setError(null);
              setConfirmLong(false);
              const body = new FormData();
              body.set("file", picked);
              body.set("periodKey", periodKey);
              setReading(true);
              start(async () => {
                try {
                  const result = await readHoursUpload(body);
                  if (result.ok) setRead(result);
                  else setError(result.message);
                } catch {
                  setError("The file could not be sent. Check your connection and try again.");
                } finally {
                  setReading(false);
                }
              });
            }}
          />
        </div>
        {reading ? <p className="text-sm text-muted-foreground">Reading the file…</p> : null}
        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}

        {check ? (
          <div className="space-y-3" data-testid="hours-upload-check">
            <p className="text-sm">
              <span className="font-medium">{read.fileName}</span>: {check.rows.length} {check.rows.length === 1 ? "person" : "people"},{" "}
              {check.ready} to save.
            </p>
            {check.fileErrors.length > 0 ? (
              <ul className="space-y-1 rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
                {check.fileErrors.map((problem) => (
                  <li key={`${problem.line}-${problem.message}`}>Line {problem.line}: {problem.message}</li>
                ))}
              </ul>
            ) : null}
            <ul className="divide-y rounded-lg border">
              {check.rows.map((row) => (
                <li key={`${row.line}-${row.number}`} className="flex flex-wrap items-start justify-between gap-3 p-3" data-testid="hours-upload-row">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {row.name ?? row.number} <span className="text-xs font-normal text-muted-foreground">{row.number} · line {row.line}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {row.totalHours} h on {row.daysWorked} {row.daysWorked === 1 ? "day" : "days"}
                      {row.longDays > 0 ? ` · ${row.longDays} long ${row.longDays === 1 ? "day" : "days"}` : ""} · {row.reason}
                    </p>
                  </div>
                  <Badge variant={STATUS[row.status].tone}>{STATUS[row.status].label}</Badge>
                </li>
              ))}
            </ul>
            {check.notInFile.length > 0 ? (
              <p className="text-sm text-muted-foreground">
                Not in the file, so their hours stay as they are: {check.notInFile.map((person) => person.name).join(", ")}.
              </p>
            ) : null}
            {check.ready > 0 ? (
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4" checked={submit} onChange={(event) => setSubmit(event.target.checked)} />
                  Send them for approval as well (somebody else approves)
                </label>
                {check.longDays > 0 ? (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4" checked={confirmLong} onChange={(event) => setConfirmLong(event.target.checked)} data-testid="hours-upload-long" />
                    {check.longDays === 1 ? `The day over ${check.longDayHours} hours is right` : `The ${check.longDays} days over ${check.longDayHours} hours are right`}
                  </label>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={busy || (check.longDays > 0 && !confirmLong)}
                    data-testid="hours-upload-save"
                    onClick={() =>
                      start(async () => {
                        try {
                          const result = await saveHoursFile({ periodKey, csv: read.csv, fileName: read.fileName, confirmLong, submit, expected: check.ready });
                          if (!result.ok) {
                            setError(result.message);
                            return;
                          }
                          toast.success(result.message);
                          reset();
                          router.refresh();
                        } catch {
                          setError("It could not be saved. Check your connection and try again.");
                        }
                      })
                    }
                  >
                    <Upload /> Save hours for {check.ready} {check.ready === 1 ? "person" : "people"}
                  </Button>
                  <Button type="button" variant="ghost" onClick={reset} disabled={busy}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <Button type="button" variant="outline" onClick={reset}>
                Choose another file
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </CalmCard>
  );
}
