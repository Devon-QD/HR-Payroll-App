import Link from "next/link";

import { cn } from "@/lib/utils";

/** My Profile → Pay & expenses: switch between payslips, TD4s and expense claims (Board members: no expenses). */
export function MePaySwitch({ current, showExpenses = true }: { current: "payslips" | "expenses" | "td4"; showExpenses?: boolean }) {
  const items = [
    { key: "payslips", label: "Payslips", href: "/me/payslips" },
    { key: "td4", label: "TD4", href: "/me/td4" },
    ...(showExpenses ? [{ key: "expenses", label: "Expenses", href: "/me/expenses" }] : []),
  ] as const;
  return (
    <nav aria-label="Pay and expenses" className="inline-flex gap-1 rounded-lg border border-border/70 bg-muted/30 p-1" data-testid="me-pay-switch">
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          aria-current={item.key === current ? "page" : undefined}
          className={cn(
            "rounded-md px-3 py-1 text-sm font-medium",
            item.key === current ? "bg-card text-heading shadow-xs" : "text-muted-foreground hover:text-heading",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
