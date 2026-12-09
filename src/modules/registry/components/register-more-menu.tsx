"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type RegisterMoreItem = {
  key: string;
  label: string;
  href: string;
  /** A file download (route handler), not a page: plain link. */
  download?: boolean;
};

/**
 * The register's less frequent actions (register existing, reserve several,
 * import, export) behind one "More" button, so the header has a single
 * primary action: Generate reference.
 */
export function RegisterMoreMenu({ items }: { items: RegisterMoreItem[] }) {
  if (items.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" data-testid="register-more" />}>
        More
        <ChevronDown aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        {items.map((item) => (
          <DropdownMenuItem
            key={item.key}
            nativeButton={false}
            render={item.download ? <a href={item.href} /> : <Link href={item.href} />}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
