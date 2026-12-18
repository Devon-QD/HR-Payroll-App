import { cn } from "@/lib/utils";
import { DensityFrame } from "@/src/components/app/collection/density";

/**
 * Report result grid. Shares the DataTable look (header row, density,
 * dividers) while keeping the children API the report screens use; the
 * column-definition version arrives with the Report template (Phase B L7).
 * Print views use `report-print-table.tsx` and are unaffected.
 */

type ReportTableProps = {
  headers: string[];
  children: React.ReactNode;
  className?: string;
};

export function ReportTable({ headers, children, className }: ReportTableProps) {
  return (
    <DensityFrame className={cn("overflow-x-auto", className)}>
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="text-xs uppercase text-muted-foreground">
          <tr className="border-b border-border">
            {headers.map((header) => (
              <th
                key={header}
                scope="col"
                className="py-3 pr-4 font-medium group-data-[density=compact]/dt:py-1.5"
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">{children}</tbody>
      </table>
    </DensityFrame>
  );
}

export function ReportTableRow({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <tr className="align-top transition-colors duration-hover hover:bg-muted/20">
      {children}
    </tr>
  );
}

export function ReportTableCell({
  children,
  className,
  colSpan,
  style,
}: {
  children?: React.ReactNode;
  className?: string;
  colSpan?: number;
  style?: React.CSSProperties;
}) {
  return (
    <td
      colSpan={colSpan}
      style={style}
      className={cn(
        "py-2.5 pr-4 group-data-[density=compact]/dt:py-1",
        className,
      )}
    >
      {children}
    </td>
  );
}
