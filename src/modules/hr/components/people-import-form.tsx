"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Download, FileSpreadsheet, Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { checkPeopleFile, readPeopleUpload, sendPeopleFile, type ReadFile } from "@/src/modules/hr/actions/people-import";
import { RequirementPicker } from "@/src/modules/hr/components/requirement-picker";
import { MAX_PEOPLE, PEOPLE_COLUMNS, type PeopleColumn } from "@/src/modules/hr/lib/people-import";
import { STANDING_LABEL, STANDINGS } from "@/src/modules/hr/lib/registration";
import type { CheckedPerson } from "@/src/modules/hr/services/people-import";

const SELECT = "flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm";

/** Choose a file, match its columns, see every problem, then send it for review. */
export function PeopleImportForm() {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<ReadFile | null>(null);
  const [mapping, setMapping] = useState<(PeopleColumn | null)[]>([]);
  const [standing, setStanding] = useState("");
  const [asking, setAsking] = useState(false);
  const [keys, setKeys] = useState<string[]>([]);
  const [checked, setChecked] = useState<{ rows: CheckedPerson[]; ready: number } | null>(null);

  const run = (work: () => Promise<{ ok: boolean; message?: string }>) => {
    setError(null);
    start(async () => {
      try {
        const result = await work();
        if (!result.ok) setError(result.message ?? "It could not be done.");
      } catch {
        setError("It could not be done. Check your connection and try again.");
      }
    });
  };
  const request = () => ({ csv: file!.csv, mapping, options: { standing, requirementKeys: asking ? keys : [] } });
  // A change after checking means the check no longer holds.
  const edit = (change: () => void) => { change(); setChecked(null); };
  const problems = checked?.rows.filter((row) => row.problems.length > 0) ?? [];

  return (
    <div className="flex flex-col gap-3.5" data-testid="people-import">
      {error ? <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</div> : null}

      <CalmCard icon={FileSpreadsheet} title="1. Choose the file">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="file"
            accept=".xlsx,.csv"
            aria-label="File of people"
            className="max-w-sm"
            disabled={busy}
            onChange={(event) => {
              const picked = event.target.files?.[0];
              if (!picked) return;
              setFile(null);
              setChecked(null);
              const body = new FormData();
              body.set("file", picked);
              run(async () => {
                const read = await readPeopleUpload(body);
                if (read.ok) { setFile(read); setMapping(read.mapping); }
                return read;
              });
            }}
          />
          <Button variant="outline" nativeButton={false} render={<a href="/people/employees/import/template" download />}><Download />Get an empty file</Button>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">Excel or CSV, up to {MAX_PEOPLE} people. The empty file lists your departments and positions. Contracts, pay and leave balances are not brought in; add those on each record.</p>
      </CalmCard>

      {file ? (
        <>
          <CalmCard title="2. Match the columns" meta={<span className="text-sm text-muted-foreground">{file.lines} {file.lines === 1 ? "person" : "people"}</span>}>
            <ul className="divide-y divide-border">
              {file.header.map((name, i) => (
                <li key={i} className="grid items-center gap-2 py-2 text-sm sm:grid-cols-2">
                  <div className="min-w-0"><p className="font-medium">{name || `Column ${i + 1}`}</p>{file.sample[i] ? <p className="truncate text-xs text-muted-foreground">{file.sample[i]}</p> : null}</div>
                  <select aria-label={`${name || `Column ${i + 1}`} fills`} value={mapping[i] ?? ""} onChange={(e) => edit(() => setMapping(mapping.map((m, j) => (j === i ? ((e.target.value || null) as PeopleColumn | null) : m))))} className={SELECT}>
                    <option value="">Leave out</option>
                    {PEOPLE_COLUMNS.map((c) => <option key={c.key} value={c.key}>{"required" in c ? `${c.label} (needed)` : c.label}</option>)}
                  </select>
                </li>
              ))}
            </ul>
          </CalmCard>

          <CalmCard title="3. Their onboarding">
            <label className="block max-w-sm text-sm">
              <span className="font-medium">For everyone in this file</span>
              <select value={standing} onChange={(e) => edit(() => setStanding(e.target.value))} className={`${SELECT} mt-2`}>
                <option value="">Not assessed</option>
                {STANDINGS.map((s) => <option key={s} value={s}>{STANDING_LABEL[s]}</option>)}
              </select>
            </label>
            <label className="mt-4 flex items-start gap-2.5 text-sm">
              <input type="checkbox" checked={asking} onChange={(e) => edit(() => setAsking(e.target.checked))} className="mt-0.5 size-4 accent-primary" />
              <span>Start onboarding for things that are missing<span className="block text-xs text-muted-foreground">Off unless you tick it. Opens a short onboarding for each person when they are approved.</span></span>
            </label>
            {asking ? <div className="mt-3"><RequirementPicker ticked={keys} onChange={(next) => edit(() => setKeys(next))} /></div> : null}
            <p className="mt-4 text-sm text-muted-foreground">No invitations are sent. Send them later from Access.</p>
          </CalmCard>

          <CalmCard
            title="4. Check and send"
            meta={
              <Button variant={checked ? "outline" : "default"} size="sm" disabled={busy || (asking && keys.length === 0)} onClick={() => run(async () => { const result = await checkPeopleFile(request()); if (result.ok) setChecked(result); return result; })}>
                {busy ? "Checking…" : checked ? "Check again" : "Check the file"}
              </Button>
            }
          >
            {!checked ? <p className="text-sm text-muted-foreground">Nothing is added by checking.</p> : (
              <div className="space-y-4" data-testid="import-result">
                <p className="text-sm"><span className="font-medium">{checked.ready} ready.</span>{problems.length ? ` ${problems.length} ${problems.length === 1 ? "line needs" : "lines need"} fixing and will be left out.` : ""}</p>
                {problems.length ? (
                  <ul className="max-h-96 divide-y divide-border overflow-y-auto rounded-lg border border-border px-3 text-sm">
                    {problems.map((row) => (
                      <li key={row.line} className="py-2"><p className="font-medium">Line {row.line} · {row.name}</p><ul className="text-muted-foreground">{row.problems.map((p) => <li key={p}>{p}</li>)}</ul></li>
                    ))}
                  </ul>
                ) : null}
                {checked.ready ? (
                  <Button
                    disabled={busy}
                    onClick={() => run(async () => {
                      const result = await sendPeopleFile({ ...request(), fileName: file.fileName, expected: checked.ready });
                      if (result.ok) { toast.success(result.message); router.push("/people/drafts"); } else setChecked(null);
                      return result;
                    })}
                  >
                    <Send />Send {checked.ready} for review
                  </Button>
                ) : null}
              </div>
            )}
          </CalmCard>
        </>
      ) : null}
    </div>
  );
}
