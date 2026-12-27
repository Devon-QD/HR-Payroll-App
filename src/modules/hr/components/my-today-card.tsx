import Link from "next/link";
import { CalendarDays, CircleAlert, CircleCheck, LifeBuoy, PartyPopper, Sun, UserRound, Wallet, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CalmCard } from "@/src/components/record/detail";
import type { MyTodayRow } from "@/src/modules/hr/lib/my-today";

const ICON: Record<MyTodayRow["kind"], { icon: LucideIcon; tone: string }> = {
  attention: { icon: CircleAlert, tone: "text-warning-ink" },
  leave: { icon: CalendarDays, tone: "text-primary" },
  payslip: { icon: Wallet, tone: "text-primary" },
  holiday: { icon: PartyPopper, tone: "text-primary" },
};

/** First on My Profile: what needs you, what is coming, and the four things people come for. */
export function MyTodayCard({ title, line, rows, canAskForLeave, canThank = false }: { title: string; line: string; rows: MyTodayRow[]; canAskForLeave: boolean; canThank?: boolean }) {
  const shortcuts: { label: string; href: string; icon: LucideIcon }[] = [
    ...(canAskForLeave ? [{ label: "Ask for leave", href: "/me/leave/new", icon: CalendarDays }] : []),
    { label: "My payslips", href: "/me/payslips", icon: Wallet },
    { label: "My details", href: "/me#update-details", icon: UserRound },
    { label: "Ask for help", href: "/messages/r/new", icon: LifeBuoy },
  ];
  const clear = !rows.some((row) => row.kind === "attention");
  return (
    <CalmCard icon={Sun} title={title} action={canThank ? { label: "Say thanks", href: "/me/thanks" } : undefined} data-testid="my-today">
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        {clear ? <CircleCheck className="size-4 shrink-0 text-success" aria-hidden /> : null}
        {line}
      </p>
      <nav aria-label="Shortcuts" className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {shortcuts.map(({ label, href, icon: Icon }) => (
          <Button key={href} variant="outline" className="h-11 justify-start" nativeButton={false} render={<Link href={href} />}>
            <Icon aria-hidden className="text-primary" />
            {label}
          </Button>
        ))}
      </nav>
      {rows.length > 0 ? (
        <ul className="mt-3 divide-y divide-border border-t border-border">
          {rows.map((row) => {
            const { icon: Icon, tone } = ICON[row.kind];
            return (
              <li key={row.id} className="flex min-h-14 items-center gap-3 py-2 text-sm" data-today-row={row.kind}>
                <Icon aria-hidden className={`size-5 shrink-0 ${tone}`} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{row.title}</p>
                  {row.detail ? <p className="text-muted-foreground">{row.detail}</p> : null}
                </div>
                {row.href ? (
                  <Link href={row.href} aria-label={`${row.action}: ${row.title}`} className="shrink-0 px-2 py-2 font-medium text-primary underline-offset-4 hover:underline">
                    {row.action}
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </CalmCard>
  );
}
