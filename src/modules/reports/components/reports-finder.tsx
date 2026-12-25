"use client";

import Link from "next/link";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { CalendarDays, Search, Star } from "lucide-react";
import { toast } from "sonner";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { saveReportFavourite } from "@/src/modules/reports/actions/save-report-favourite";
import { REPORT_CATEGORY_LABELS, type ReportCategoryId } from "@/src/modules/reports/lib/report-category";
import { COLUMN_SIZE, findReports, firstReports, shortReportTitle, type HubReport } from "@/src/modules/reports/lib/reports-hub";

type FinderReport = HubReport & { category: ReportCategoryId; opened: string };

const COLUMNS: ReportCategoryId[] = ["people", "payroll", "assets", "administration"];
const groupName = (category: string) => REPORT_CATEGORY_LABELS[category as ReportCategoryId];
const card = "rounded-xl border bg-card shadow-card";

/** Reports: search first, then what is due, your favourites, and everything by group. */
export function ReportsFinder({
  reports,
  due,
  favourites,
  category,
  query,
}: {
  reports: FinderReport[];
  due: { reportId: string; detail: string }[];
  favourites: string[];
  /** One group in full, from the menu or "All". */
  category?: ReportCategoryId;
  query: string;
}) {
  const [typed, setTyped] = useState(query);
  const [, startTransition] = useTransition();
  const [stars, setStar] = useOptimistic(favourites, (now: string[], change: { id: string; on: boolean }) =>
    change.on ? [...now, change.id] : now.filter((id) => id !== change.id),
  );

  // Kept in the address, so going back from a report finds the search again.
  useEffect(() => {
    const timer = setTimeout(() => {
      const url = new URL(window.location.href);
      if ((url.searchParams.get("query") ?? "") === typed.trim()) return;
      if (typed.trim()) url.searchParams.set("query", typed.trim());
      else url.searchParams.delete("query");
      window.history.replaceState(null, "", url);
    }, 300);
    return () => clearTimeout(timer);
  }, [typed]);

  const toggle = (report: FinderReport) => {
    const on = !stars.includes(report.id);
    startTransition(async () => {
      setStar({ id: report.id, on });
      const result = await saveReportFavourite(report.id, on);
      if (!result.ok) toast.error(result.message);
    });
  };
  const star = (report: FinderReport) => {
    const on = stars.includes(report.id);
    return (
      <button
        type="button"
        aria-pressed={on}
        aria-label={on ? `Remove ${report.title} from your favourites` : `Add ${report.title} to your favourites`}
        title={on ? "Remove from your favourites" : "Add to your favourites"}
        onClick={() => toggle(report)}
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-md transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary",
          on ? "text-primary" : "text-muted-foreground/60 hover:text-foreground",
        )}
      >
        <Star className="size-4" fill={on ? "currentColor" : "none"} aria-hidden />
      </button>
    );
  };

  const byId = new Map(reports.map((report) => [report.id, report]));
  const dueSoon = due.flatMap((row) => (byId.has(row.reportId) ? [{ ...row, report: byId.get(row.reportId)! }] : []));
  const mine = stars.flatMap((id) => byId.get(id) ?? []);
  const searching = typed.trim() !== "";
  const inGroup = category ? reports.filter((report) => report.category === category) : reports;
  const found = findReports(inGroup, typed, groupName);

  return (
    <div className="grid gap-5" data-testid="reports-finder">
      <div className="relative" role="search">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={typed}
          onValueChange={setTyped}
          placeholder={`Search ${inGroup.length} reports: try “sick leave” or “NIS”`}
          aria-label="Search reports"
          autoComplete="off"
          className="h-11 pl-10"
        />
      </div>

      {searching || category ? (
        <section aria-labelledby="reports-list" className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5 sm:px-5">
            <h2 id="reports-list" className="text-base font-semibold text-heading">
              {searching ? `${found.length} found${category ? ` in ${groupName(category)}` : ""}` : groupName(category!)}
            </h2>
            {category ? (
              <Link href="/reports" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
                All reports
              </Link>
            ) : null}
          </div>
          {found.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground" role="status">
              No report matches “{typed.trim()}”.
            </p>
          ) : (
            <ul className="divide-y">
              {found.map((report) => (
                <li key={report.id} className="flex items-center gap-2 pr-3">
                  <Link href={report.href} className="min-w-0 flex-1 px-4 py-3 transition-colors hover:bg-tint sm:px-5">
                    <span className="block text-sm font-medium text-heading">{report.title}</span>
                    <span className="block text-sm text-muted-foreground">{report.description}</span>
                  </Link>
                  {star(report)}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <>
          {dueSoon.length > 0 ? (
            <section aria-labelledby="reports-due" className="grid gap-3" data-testid="reports-due">
              <h2 id="reports-due" className="text-base font-semibold text-heading">Due soon</h2>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {dueSoon.map(({ report, detail }) => (
                  <li key={report.id}>
                    <Link href={report.href} className={cn(card, "flex h-full items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-tint")}>
                      <CalendarDays className="size-4.5 shrink-0 text-primary" aria-hidden />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-heading">{shortReportTitle(report.title)}</span>
                        <span className="block text-xs text-muted-foreground">{detail}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="reports-favourites" className="grid gap-3" data-testid="reports-favourites">
            <h2 id="reports-favourites" className="text-base font-semibold text-heading">Your favourites</h2>
            {mine.length === 0 ? (
              <p className="text-sm text-muted-foreground">Press the star beside a report to keep it here.</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {mine.map((report) => (
                  <li key={report.id} className={cn(card, "flex items-center gap-1 pl-2")}>
                    {star(report)}
                    <Link href={report.href} className="min-w-0 flex-1 rounded-r-xl py-3.5 pr-4 pl-1.5 transition-colors hover:bg-tint">
                      <span className="block text-sm font-semibold text-heading">{shortReportTitle(report.title)}</span>
                      <span className="block text-xs text-muted-foreground">{report.opened}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {COLUMNS.map((id) => {
              const all = firstReports(reports.filter((report) => report.category === id));
              if (all.length === 0) return null;
              return (
                <section key={id} aria-labelledby={`reports-${id}`} className={card} data-testid={`reports-${id}`}>
                  <h2 id={`reports-${id}`} className="border-b px-5 py-3.5 text-base font-semibold text-heading">
                    {groupName(id)}
                  </h2>
                  <ul className="py-1.5">
                    {all.slice(0, COLUMN_SIZE).map((report) => (
                      <li key={report.id} className="flex items-center pr-2">
                        <Link href={report.href} title={report.description} className="min-w-0 flex-1 px-5 py-2 text-sm text-heading underline-offset-4 hover:text-primary hover:underline">
                          {shortReportTitle(report.title)}
                        </Link>
                        {star(report)}
                      </li>
                    ))}
                  </ul>
                  {all.length > COLUMN_SIZE ? (
                    <Link href={`/reports?category=${id}`} className="block px-5 pt-1 pb-4 text-sm font-medium text-primary underline-offset-4 hover:underline">
                      All {all.length}
                    </Link>
                  ) : null}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
