import { ageText, DISPOSAL_REASON_LABELS, LIFETIME_MIN, type LifetimeRow, type Lifetimes } from "@/src/modules/assets/lib/asset-lifetime";
import type { ReportExportTable } from "@/src/modules/reports/lib/report-export-table";

/** "4 years 2 months", or why there is no average. */
export function lastsLabel(row: LifetimeRow): string {
  return row.averageDays === null ? `Needs ${LIFETIME_MIN} with dates, has ${row.counted}` : ageText(row.averageDays);
}
export function rangeLabel(row: LifetimeRow): string {
  return row.shortestDays === null || row.longestDays === null ? "" : `${ageText(row.shortestDays)} to ${ageText(row.longestDays)}`;
}
export const reasonLabel = (row: LifetimeRow) => (row.reason ? DISPOSAL_REASON_LABELS[row.reason] : "Not recorded");

/** What the averages leave out, in words. */
export function leftOut(totals: Lifetimes["totals"]): string[] {
  const s = (n: number) => (n === 1 ? "" : "s");
  const gone = totals.lost + totals.stolen;
  return [
    gone ? `${gone} lost or stolen asset${s(gone)} ${gone === 1 ? "is" : "are"} left out of the averages.` : null,
    totals.retiredNoDate ? `${totals.retiredNoDate} retired asset${s(totals.retiredNoDate)} ${totals.retiredNoDate === 1 ? "has" : "have"} no received or bought date, or no retired date, so ${totals.retiredNoDate === 1 ? "it is" : "they are"} not counted.` : null,
    totals.inUseNoDate ? `${totals.inUseNoDate} asset${s(totals.inUseNoDate)} in use ${totals.inUseNoDate === 1 ? "has" : "have"} no received or bought date, so ${totals.inUseNoDate === 1 ? "it" : "they"} cannot be listed as likely next.` : null,
  ].filter((v): v is string => v !== null);
}

export function buildAssetLifetimesExportTables(data: Lifetimes): ReportExportTable[] {
  const metadata = [
    { label: "Retired", value: String(data.totals.retired) },
    ...leftOut(data.totals).map((value) => ({ label: "Note", value })),
  ];
  const table = (title: string, sheetName: string, header: string, rows: LifetimeRow[]): ReportExportTable => ({
    title,
    sheetName,
    emptyMessage: "Nothing has been retired yet.",
    metadata,
    columns: [
      { header, key: "label", width: 30 },
      { header: "Retired", key: "retired", kind: "integer", width: 10 },
      { header: "Usually lasts", key: "lasts", width: 26 },
      { header: "Shortest to longest", key: "range", width: 38 },
      { header: "Main reason", key: "reason", width: 16 },
      { header: "In use now", key: "inUse", kind: "integer", width: 12 },
    ],
    rows: rows.map((r) => ({ label: r.label, retired: r.retired, lasts: lastsLabel(r), range: rangeLabel(r), reason: reasonLabel(r), inUse: r.inUse })),
  });
  return [
    table("How long things last", "By kind", "Kind", data.kinds),
    table("By department", "By department", "Department", data.departments),
    {
      title: "Likely next",
      sheetName: "Likely next",
      emptyMessage: "Nothing in use is near the age its kind usually lasts.",
      metadata,
      columns: [
        { header: "Asset", key: "label", width: 36 },
        { header: "Kind", key: "kind", width: 22 },
        { header: "Department", key: "department", width: 24 },
        { header: "With", key: "holder", width: 24 },
        { header: "Age", key: "age", width: 20 },
        { header: "Usually lasts", key: "usual", width: 20 },
        { header: "Reaches it on", key: "dueOn", kind: "date", width: 14 },
      ],
      rows: data.next.map((r) => ({ label: r.label, kind: r.kind, department: r.department ?? "", holder: r.holder ?? "", age: ageText(r.ageDays), usual: ageText(r.usualDays), dueOn: r.dueOn })),
    },
    {
      title: "Why things stop being used",
      sheetName: "Why",
      emptyMessage: "Nothing has been retired, lost or stolen yet.",
      metadata,
      columns: [
        { header: "Reason", key: "label", width: 24 },
        { header: "Assets", key: "count", kind: "integer", width: 10 },
      ],
      rows: data.reasons.map((r) => ({ label: r.label, count: r.count })),
      sumColumns: ["count"],
    },
  ];
}
