import type { ComponentPropsWithoutRef } from "react";

import { cn } from "@/lib/utils";
import {
  formatMoneyParts,
  type FormatMoneyOptions,
  type MoneyValue,
} from "@/src/lib/format";

export type MoneyAmountSize = "sm" | "md" | "lg" | "card";

const sizeClass: Record<MoneyAmountSize, string> = {
  /** Dense table cells / inline meta. */
  sm: "text-sm font-medium",
  /** Default body / detail values. */
  md: "text-base font-semibold",
  /** Hero / spotlight figures. */
  lg: "text-2xl font-semibold tracking-tight",
  /** HubMetricTile-like summary cards (currency stacked above amount). */
  card: "text-[0.9375rem] font-semibold tracking-tight sm:text-base",
};

export type MoneyAmountProps = {
  value: MoneyValue;
  currency?: string;
  /**
   * When false, renders the numeric amount only (page/column already
   * establishes currency). Defaults to true when `currency` is set.
   */
  showCurrency?: boolean;
  fallback?: string;
  size?: MoneyAmountSize;
  /** Right-align for table cells / numeric columns. */
  align?: "start" | "end";
  className?: string;
} & Omit<ComponentPropsWithoutRef<"span">, "children">;

/**
 * Shared money display: currency code + `1,234.00` with tabular numerals.
 *
 * - `sm` / `md` / `lg`: inline `TTD` + amount (nowrap) for tables/detail.
 * - `card`: stacks muted currency above the amount so KPI tiles fit without
 *   truncating figures in multi-column grids.
 */
export function MoneyAmount({
  value,
  currency,
  showCurrency,
  fallback = "",
  size = "md",
  align = "start",
  className,
  ...props
}: MoneyAmountProps) {
  const options: FormatMoneyOptions = { currency, fallback };
  const parts = formatMoneyParts(value, options);

  if (!parts) {
    return (
      <span
        className={cn(
          "tabular-nums text-muted-foreground",
          sizeClass[size],
          align === "end" && "text-right",
          className,
        )}
        {...props}
      >
        {fallback}
      </span>
    );
  }

  const includeCurrency =
    showCurrency ?? Boolean(parts.currency && parts.currency.length > 0);
  const stacked = size === "card";

  return (
    <span
      className={cn(
        "min-w-0 tabular-nums text-foreground",
        sizeClass[size],
        stacked
          ? cn(
              "flex flex-col gap-0.5",
              align === "end" ? "items-end text-right" : "items-start",
            )
          : cn(
              "inline-flex max-w-full items-baseline gap-1.5 whitespace-nowrap",
              // Fill the table cell so justify-end actually pins amounts right.
              align === "end" && "flex w-full justify-end text-right",
            ),
        className,
      )}
      title={parts.formatted}
      {...props}
    >
      {includeCurrency && parts.currency ? (
        <span
          className={cn(
            "shrink-0 font-medium tracking-wide text-muted-foreground",
            stacked ? "text-[10px] uppercase" : "text-[0.72em]",
          )}
        >
          {parts.currency}
        </span>
      ) : null}
      <span className="tabular-nums">{parts.amount}</span>
    </span>
  );
}
