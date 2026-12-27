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
  /** Excel only: percentages out of 100, with a small bar behind each. */
  bar?: boolean;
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
  /** Totals to repeat on the tiles above the table. */
  summary?: string[];
  /** What the rows are, for the count tile: "Records" unless given; null for no count. */
  countLabel?: string | null;
  /** The report's main result, in bold. */
  emphasis?: string;
  emptyMessage?: string;
  /** Warning bar for figures that are not final. */
  previewLabel?: string;
  /**
   * A colour (hex, "#2a78d6") per row, or null: a thick coloured edge on the
   * first cell and a light wash across the row, for rows of one kind (such
   * as a leave type). The first column should name the kind.
   */
  rowAccents?: Array<string | null>;
  /** The same for the subtotal rows, washed a little stronger. */
  subtotalAccents?: Array<string | null>;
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
