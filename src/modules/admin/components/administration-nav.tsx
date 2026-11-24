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
} from "lucide-react";

import { cn } from "@/lib/utils";
import { UI_MOTION } from "@/src/config/ui-typography";

const items = [
  {
    title: "Organization",
    href: "/administration/organization",
    icon: Building2,
  },
  {
    title: "Users and Roles",
    href: "/administration/access",
    icon: KeyRound,
  },
  {
    title: "Numbering Sequences",
    href: "/administration/numbering-sequences",
    icon: Hash,
  },
  {
    title: "Domain Settings",
    href: "/administration/settings",
    icon: Settings2,
  },
  {
    title: "System Email",
    href: "/administration/notifications/email",
    icon: Mail,
  },
  {
    title: "Audit Trail",
    href: "/administration/audit",
    icon: FileClock,
  },
];

export function AdministrationNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Administration navigation"
      className="-mt-1 flex flex-wrap gap-x-1 gap-y-0.5"
    >
      {items.map((item) => {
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
