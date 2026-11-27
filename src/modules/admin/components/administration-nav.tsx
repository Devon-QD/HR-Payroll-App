"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  FileClock,
  Hash,
  KeyRound,
  Mail,
  Settings2,
  Tags,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { UI_MOTION } from "@/src/config/ui-typography";
import { useAuth } from "@/src/modules/auth/context/auth-provider";

const administrationAccess = ["administration.view"] as const;

const items = [
  {
    title: "Organization",
    href: "/administration/organization",
    icon: Building2,
    anyOf: administrationAccess,
  },
  {
    title: "Users and Roles",
    href: "/administration/access",
    icon: KeyRound,
    anyOf: administrationAccess,
  },
  {
    title: "Numbering Sequences",
    href: "/administration/numbering-sequences",
    icon: Hash,
    anyOf: administrationAccess,
  },
  {
    title: "Allowances",
    href: "/administration/allowances",
    icon: Tags,
    anyOf: administrationAccess,
  },
  {
    title: "Advanced Settings",
    href: "/administration/settings",
    icon: Settings2,
    anyOf: administrationAccess,
  },
  {
    title: "System Email",
    href: "/administration/notifications/email",
    icon: Mail,
    anyOf: administrationAccess,
  },
  {
    title: "Audit Trail",
    href: "/administration/audit",
    icon: FileClock,
    anyOf: administrationAccess,
  },
];

export function AdministrationNav() {
  const pathname = usePathname();
  const { canAny } = useAuth();
  const visibleItems = items.filter((item) => canAny(...item.anyOf));

  if (visibleItems.length === 0) {
    return null;
  }

  return (
    <nav
      aria-label="Administration navigation"
      className="-mt-1 flex flex-wrap gap-x-1 gap-y-0.5"
    >
      {visibleItems.map((item) => {
        const Icon = item.icon;
        const active = pathname.startsWith(item.href);

        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm",
              UI_MOTION.control,
              active
                ? cn(UI_MOTION.tabActive, "font-medium")
                : UI_MOTION.tabIdle,
            )}
          >
            <Icon className="size-3.5 shrink-0" />
            {item.title}
          </Link>
        );
      })}
    </nav>
  );
}
