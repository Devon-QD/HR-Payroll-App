"use client";

import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import Link from "@/src/components/app/link";
import { useOptionalShell } from "@/src/components/shell/shell-context";

/**
 * Phones only: the pages of the open app as one drop-down at the top of the
 * page, in place of rows of page links. It lists what the app's own side
 * panel lists, so the two never disagree.
 */
export function PhonePageMenu() {
  const shell = useOptionalShell();
  const app = shell?.active;
  if (!shell || !app) return null;
  const current = shell.activeItem;
  return (
    <nav aria-label={`${app.name} pages`} className="md:hidden" data-testid="phone-page-menu">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button type="button" variant="outline" className="h-11 w-full justify-between px-3.5 text-sm font-semibold" />}
        >
          <span className="truncate">{current?.label ?? app.name}</span>
          <ChevronDown aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {app.groups.map((group) => (
            <DropdownMenuGroup key={group.id}>
              {group.label ? <DropdownMenuLabel>{group.label}</DropdownMenuLabel> : null}
              {group.items.map((item) => (
                <DropdownMenuItem
                  key={item.id}
                  nativeButton={false}
                  render={<Link href={item.href} aria-current={current?.id === item.id ? "page" : undefined} />}
                  onClick={() => shell.enterApp(app.id)}
                  className={current?.id === item.id ? "bg-muted font-medium" : undefined}
                >
                  {item.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}
