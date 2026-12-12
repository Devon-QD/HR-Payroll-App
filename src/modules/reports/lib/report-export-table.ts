/** Shared column/row model for CSV and styled XLSX report exports. */

export type ReportExportColumnKind =
  | "text"
  | "number"
  | "integer"
  | "currency"
  | "date"
  | "datetime";

export type ReportExportColumn = {
  header: string;
  key: string;
  kind?: ReportExportColumnKind;
  /** Default width hint (characters). */
  width?: number;
  /** ISO currency code for currency columns (default TTD). */
  currency?: string;
  /** Excel only: whole numbers without decimals, in a mixed column. */
  plainWhole?: boolean;
  /** Excel only: read a real number where the CSV has formatted wording. */
  excel?: { key: string; kind: ReportExportColumnKind };
};

export type ReportExportMetadataLine = {
  label: string;
  value: string;
};

export type ReportExportTable = {
  title: string;
  sheetName?: string;
  metadata?: ReportExportMetadataLine[];
  columns: ReportExportColumn[];
  rows: Array<Record<string, string | number | null | undefined>>;
  /** Labelled part-totals, after the rows and before the totals row. */
  subtotalRows?: ReportExportTable["rows"];
  totalsRow?: Record<string, string | number | null | undefined>;

  // Excel only: the CSV file ignores everything below.

  /** Grouped headings: the key of each group's first column → its label. */
  groups?: Record<string, string>;
  /** Columns to total when the report has no totals row of its own. */
  sumColumns?: string[];
  /** Totals to repeat at the top right. */
  summary?: string[];
  /** The report's main result, in bold. */
  emphasis?: string;
  emptyMessage?: string;
  /** Warning bar for figures that are not final. */
  previewLabel?: string;
};

export function reportTableToCsvMatrix(table: ReportExportTable): {
  headers: string[];
  rows: Array<Array<string | number | null | undefined>>;
} {
  const headers = table.columns.map((column) => column.header);
  const rows = [...table.rows, ...(table.subtotalRows ?? [])].map((row) =>
    table.columns.map((column) => row[column.key] ?? ""),
  );

  if (table.totalsRow) {
    rows.push(
      table.columns.map((column) => table.totalsRow?.[column.key] ?? ""),
    );
  }

  return { headers, rows };
}
