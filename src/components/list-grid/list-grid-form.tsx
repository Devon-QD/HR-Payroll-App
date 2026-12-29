"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ClipboardPaste, Plus, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { isBlankRow, MAX_LIST, parsePaste, placePaste, problemColumn, type ListCheck, type ListColumn, type ListRow, type ListSaved } from "@/src/lib/list-grid";

type Line = { id: number; cells: ListRow; problems: string[] };

/**
 * A list to type into, or to paste a spreadsheet into. Checking marks what
 * needs fixing on its own line; nothing is saved until the check is accepted.
 */
export function ListGridForm({ columns, noun, saveLabel, check, save, doneHref, testId }: {
  columns: ListColumn[];
  noun: { one: string; many: string };
  /** "Send 4 assets for review". */
  saveLabel: string;
  check: (rows: ListRow[]) => Promise<ListCheck>;
  /** `key` is the same however often one press is sent. */
  save: (rows: ListRow[], key: string) => Promise<ListSaved>;
  doneHref: string;
  testId: string;
}) {
  const router = useRouter();
  const base = useId();
  const nextId = useRef(5);
  const [lines, setLines] = useState<Line[]>(() => Array.from({ length: 5 }, (_, id) => ({ id, cells: {}, problems: [] })));
  const [more, setMore] = useState(false);
  const [extra, setExtra] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Lines that passed the last check; null once anything has changed. */
  const [ready, setReady] = useState<number | null>(null);
  const [key, setKey] = useState("");
  const [busy, start] = useTransition();
  const shown = columns.filter((c) => !c.more || more || extra.includes(c.key));
  const filled = lines.filter((line) => !isBlankRow(line.cells));

  const change = (next: Line[]) => {
    setLines(next);
    setReady(null);
  };
  const setCell = (id: number, column: string, value: string) => change(lines.map((line) => (line.id === id ? { ...line, cells: { ...line.cells, [column]: value }, problems: [] } : line)));

  function paste(event: React.ClipboardEvent<HTMLInputElement>, row: number, column: string) {
    const text = event.clipboardData.getData("text/plain");
    // One plain value is an ordinary paste.
    if (!/[\t\n\r]/.test(text.trim())) return;
    event.preventDefault();
    const table = parsePaste(text);
    if (table.length === 0) return;
    const placed = placePaste({ rows: lines.map((line) => line.cells), columns, shown: shown.map((c) => c.key), at: { row, key: column }, table });
    change(placed.rows.map((cells, i) => ({ id: lines[i]?.id ?? nextId.current++, cells, problems: [] })));
    setExtra((now) => [...new Set([...now, ...placed.filled])]);
    setError(null);
    setNote(
      [
        "Pasted. Look it over, then check the list.",
        placed.ignored.length ? `Left out, no matching column: ${placed.ignored.join(", ")}.` : "",
        placed.cut ? `Only ${MAX_LIST} lines fit; ${placed.cut} left out.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  function copyDown(column: ListColumn) {
    const first = filled.find((line) => line.cells[column.key]?.trim());
    if (!first) return void toast.info(`Fill in one ${column.label.toLowerCase()} first.`);
    const value = first.cells[column.key]!;
    change(lines.map((line) => (isBlankRow(line.cells) || line.cells[column.key]?.trim() ? line : { ...line, cells: { ...line.cells, [column.key]: value }, problems: [] })));
  }

  const run = (work: () => Promise<void>) => {
    setError(null);
    start(async () => {
      try {
        await work();
      } catch {
        setError("It could not be done. Check your connection and try again.");
      }
    });
  };
  const checkAll = () =>
    run(async () => {
      const result = await check(filled.map((line) => line.cells));
      if (!result.ok) return setError(result.message);
      const at = new Map(filled.map((line, i) => [line.id, result.problems[i] ?? []]));
      setLines((now) => now.map((line) => ({ ...line, problems: at.get(line.id) ?? [] })));
      setNote(null);
      setReady(result.ready);
      setKey(crypto.randomUUID());
    });
  const saveReady = () =>
    run(async () => {
      const sent = filled.filter((line) => line.problems.length === 0);
      const result = await save(sent.map((line) => line.cells), key);
      if (!result.ok) {
        setReady(null);
        return setError(result.message);
      }
      toast.success(result.message);
      const failed = new Map(sent.flatMap((line, i) => (result.problems[i]?.length ? [[line.id, result.problems[i]!] as const] : [])));
      const left = filled.filter((line) => line.problems.length > 0 || failed.has(line.id)).map((line) => ({ ...line, problems: failed.get(line.id) ?? line.problems }));
      if (left.length === 0) return router.push(doneHref);
      setLines(left);
      setReady(null);
      setNote(`${left.length} ${left.length === 1 ? "line" : "lines"} still to fix. The rest are done.`);
      router.refresh();
    });
  /** What to say under one box. Anything about the whole line, or about a box not on show, goes under the first. */
  const problemsAt = (line: Line, key: string, first: boolean) =>
    line.problems.flatMap((text) => {
      const about = problemColumn(text, line.cells, columns);
      const here = shown.some((c) => c.key === about) ? about : null;
      return here === key || (first && here === null) ? [{ text, own: here !== null }] : [];
    });
  const wrong = filled.filter((line) => line.problems.length > 0).length;
  const name = (count: number) => `${count} ${count === 1 ? noun.one : noun.many}`;

  return (
    <div className="space-y-4" data-testid={testId}>
      <p className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-sm text-muted-foreground">
        <ClipboardPaste className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>Type a line for each one. Or copy the cells in Excel, headings and all, click the first box and paste.</span>
      </p>
      {error ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {note ? (
        <p role="status" className="text-sm">
          {note}
        </p>
      ) : null}
      {columns.map((column) =>
        column.options ? (
          <datalist key={column.key} id={`${base}-${column.key}`}>
            {column.options.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>
        ) : null,
      )}
      <fieldset disabled={busy} className="min-w-0">
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="phone-cards w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="w-8 px-2 py-2 font-medium">
                  <span className="sr-only">Line</span>
                </th>
                {shown.map((column) => (
                  <th key={column.key} className="px-1.5 py-2 font-medium" title={column.hint}>
                    <span className="flex items-center gap-1 whitespace-nowrap">
                      {column.label}
                      {column.required ? <span aria-label="needed">*</span> : null}
                      <button type="button" onClick={() => copyDown(column)} aria-label={`Copy the first ${column.label.toLowerCase()} to the empty boxes`} title="Copy to all" className="rounded p-1 text-primary hover:bg-muted">
                        <ArrowDown className="size-3" aria-hidden />
                      </button>
                    </span>
                  </th>
                ))}
                <th className="w-9">
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, row) => (
                <tr key={line.id} className={cn("border-b align-top last:border-0", line.problems.length > 0 && "bg-destructive/5")} data-testid="list-line">
                  <td className="px-2 py-3.5 text-xs tabular-nums text-muted-foreground">
                    <span className="sm:hidden">Line </span>
                    {row + 1}
                  </td>
                  {shown.map((column, i) => {
                    const problems = problemsAt(line, column.key, i === 0);
                    const problemId = `${base}-problem-${line.id}-${column.key}`;
                    return (
                      <td key={column.key} data-label={column.label} className="px-1.5 py-1.5">
                        <Input
                          value={line.cells[column.key] ?? ""}
                          onChange={(event) => setCell(line.id, column.key, event.target.value)}
                          onPaste={(event) => paste(event, row, column.key)}
                          list={column.options ? `${base}-${column.key}` : undefined}
                          inputMode={column.number ? "decimal" : undefined}
                          autoComplete="off"
                          aria-label={`${column.label}, line ${row + 1}`}
                          aria-invalid={problems.some((p) => p.own) || undefined}
                          aria-describedby={problems.length > 0 ? problemId : undefined}
                          className={column.number ? "min-w-20" : "min-w-32"}
                        />
                        {problems.length > 0 ? (
                          <ul id={problemId} className="mt-1 max-w-72 space-y-0.5 text-left text-xs text-destructive">
                            {problems.map(({ text }) => (
                              <li key={text}>{text}</li>
                            ))}
                          </ul>
                        ) : null}
                      </td>
                    );
                  })}
                  <td data-label="" className="py-1.5 pr-1.5">
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove line ${row + 1}`} disabled={lines.length === 1} onClick={() => change(lines.filter((l) => l.id !== line.id))}>
                      <X aria-hidden />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={busy || lines.length >= MAX_LIST} onClick={() => setLines([...lines, { id: nextId.current++, cells: {}, problems: [] }])}>
          <Plus aria-hidden />
          Add a line
        </Button>
        {columns.some((c) => c.more && !extra.includes(c.key)) ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => setMore(!more)} aria-expanded={more}>
            {more ? "Fewer details" : "More details"}
          </Button>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-3 max-sm:ml-0 max-sm:w-full">
          <p className="text-sm text-muted-foreground" aria-live="polite" data-testid="list-result">
            {ready === null
              ? filled.length
                ? `${name(filled.length)}. Nothing is saved yet.`
                : ""
              : wrong === 0
                ? `All ${ready} ready.`
                : `${ready} ready. ${wrong} to fix${ready ? ", or save the rest first" : ""}.`}
          </p>
          <Button type="button" variant={ready ? "outline" : "default"} disabled={busy || filled.length === 0} onClick={checkAll} className="max-sm:h-11 max-sm:w-full">
            {ready === null ? (busy ? "Checking…" : "Check the list") : "Check again"}
          </Button>
          {ready ? (
            <Button type="button" disabled={busy} onClick={saveReady} className="max-sm:h-11 max-sm:w-full">
              {busy ? "Saving…" : saveLabel.replace("{n}", name(ready))}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
