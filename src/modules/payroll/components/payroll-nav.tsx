"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import {
  Banknote,
  Calculator,
  CalendarRange,
  CircleDollarSign,
  Gift,
  Landmark,
  Receipt,
  Users,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { UI_MOTION } from "@/src/config/ui-typography";
import { useAuth } from "@/src/modules/auth/context/auth-provider";

const payrollAccess = ["payroll.view", "payroll.setup", "payroll.manage"] as const;

const items = [
  {
    title: "Readiness",
    href: "/payroll",
    icon: Users,
    anyOf: payrollAccess,
  },
  {
    title: "Runs",
    href: "/payroll/runs",
    icon: CalendarRange,
    anyOf: payrollAccess,
  },
  {
    title: "Expenses",
    href: "/payroll/expenses",
    icon: Receipt,
    // Same as the page guard (expense admins: payroll or HR).
    anyOf: ["payroll.manage", "people.manage"] as const,
  },
  {
    title: "Salaries",
    href: "/payroll/salaries",
    icon: CircleDollarSign,
    anyOf: payrollAccess,
  },
  {
    title: "Board members",
    href: "/payroll/board",
    icon: Landmark,
    anyOf: payrollAccess,
  },
  {
    title: "Gratuity",
    href: "/payroll/gratuity",
    icon: Gift,
    anyOf: payrollAccess,
  },
  {
    title: "Bank changes",
    href: "/payroll/bank-changes",
    icon: Banknote,
    anyOf: ["payroll.bank_accounts.update", "payroll.manage"] as const,
  },
  {
    title: "Calculator",
    href: "/payroll/calculator",
    icon: Calculator,
    anyOf: payrollAccess,
  },
];

/** Loading cue on the clicked item while its page loads (the header stays). */
function NavPendingHint() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      className={cn(
        "size-1.5 shrink-0 rounded-full bg-current opacity-0 transition-opacity",
        pending && "animate-pulse opacity-70 motion-reduce:animate-none",
      )}
    />
  );
}

export function PayrollNav() {
  const pathname = usePathname();
  const { canAny } = useAuth();
  const visibleItems = items.filter((item) => canAny(...item.anyOf));

  if (visibleItems.length === 0) {
    return null;
  }

  return (
    <nav
      aria-label="Payroll navigation"
      // The docked Finance panel lists the same pages (shell.css hides this then).
      data-shell-duplicate-nav=""
      // Phones have one drop-down instead (PhonePageMenu).
      className="-mt-1 hidden md:flex flex-wrap gap-x-1 gap-y-0.5"
    >
      {visibleItems.map((item) => {
        const Icon = item.icon;
        const active =
          item.href === "/payroll"
            ? pathname === "/payroll" ||
              pathname.startsWith("/payroll/employees/")
            : pathname.startsWith(item.href);

        return (
          <Link
            key={item.title}
            href={item.href}
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 rounded-md px-2.5 py-2 text-sm xl:min-h-0 xl:py-1.5",
              UI_MOTION.control,
              active
                ? cn(UI_MOTION.tabActive, "font-medium")
                : UI_MOTION.tabIdle,
            )}
          >
            <Icon className="size-3.5 shrink-0" />
            {item.title}
            <NavPendingHint />
          </Link>
        );
      })}
    </nav>
  );
}
