import "@/components/ui/nx-icon-badge.css";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import Link from "@/src/components/app/link";
import type { RegisterOverviewCard } from "@/src/modules/assets/data/get-register-cards";
import { RegisterIcon } from "@/src/modules/assets/lib/register-icon";

/** Overview: one card per register. */
export function RegisterCards({ cards }: { cards: RegisterOverviewCard[] }) {
  if (cards.length === 0) return null;
  return (
    <section aria-label="Registers" className="grid gap-4 md:grid-cols-2" data-testid="overview-registers">
      {cards.map((card) => {
        const href = `/assets?register=${encodeURIComponent(card.id)}`;
        const figures = [
          ...(card.equipment > 0 ? [{ label: "equipment", count: card.equipment, href: card.supplies ? `${href}&part=equipment` : href }] : []),
          ...(card.supplies > 0 ? [{ label: card.supplies === 1 ? "kind of supplies" : "kinds of supplies", count: card.supplies, href: `${href}&part=supplies` }] : []),
        ];
        return (
          <article key={card.id} aria-label={card.name} className="flex flex-col rounded-xl border bg-card shadow-card">
            <header className="flex items-center gap-3 px-4 py-3">
              <span className="nx-icon-badge size-9 shrink-0" data-tone="default" aria-hidden>
                <RegisterIcon code={card.code} className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold break-words text-heading">{card.name}</h2>
                <p className="text-xs text-muted-foreground">{card.managers}</p>
              </div>
              <Button size="sm" variant="outline" className="max-md:h-10" nativeButton={false} aria-label={`Open ${card.name}`} render={<Link href={href} />}>
                Open
              </Button>
            </header>
            {figures.length === 0 ? <p className="border-t px-4 py-3 text-sm text-muted-foreground">Nothing in it yet.</p> : null}
            <div className={cn("flex divide-x", figures.length > 0 && "border-t")}>
              {figures.map((figure) => (
                <Link key={figure.label} href={figure.href} className="min-w-0 flex-1 px-4 py-2.5 hover:bg-muted/50">
                  <span className="block text-xl font-semibold tabular-nums text-heading">{figure.count}</span>
                  <span className="block text-xs text-muted-foreground">{figure.label}</span>
                </Link>
              ))}
            </div>
            {card.note ? (
              <div className="mt-auto flex items-center gap-3 border-t px-4 py-2.5 text-sm">
                <span aria-hidden className={cn("size-2 shrink-0 rounded-full", card.note.tone === "warning" ? "bg-warning" : "bg-info")} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words text-heading">{card.note.title}</span>
                  <span className="block text-xs text-muted-foreground">{card.note.detail}</span>
                </span>
                <Button size="sm" variant="outline" className="max-md:h-10" nativeButton={false} aria-label={`${card.note.action}: ${card.note.title}, ${card.name}`} render={<Link href={card.note.href} />}>
                  {card.note.action}
                </Button>
              </div>
            ) : null}
          </article>
        );
      })}
    </section>
  );
}
