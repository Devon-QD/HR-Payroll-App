import "@/components/ui/nx-icon-badge.css";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import Link from "@/src/components/app/link";
import type { RegisterOverviewCard } from "@/src/modules/assets/data/get-register-cards";
import type { RegisterSupply } from "@/src/modules/assets/data/get-register-supplies";
import { RegisterIcon } from "@/src/modules/assets/lib/register-icon";
import { StockStatusBadge } from "@/src/modules/inventory/components/inventory-ui";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";

export type RegisterPart = "all" | "equipment" | "supplies";

/** Everything, equipment or supplies of one register. Left out when it holds only one of the two. */
export function RegisterPartTabs({ registerId, current, equipment, supplies }: { registerId: string; current: RegisterPart; equipment: number; supplies: number }) {
  if (equipment === 0 || supplies === 0) return null;
  const parts = [
    { key: "all", label: "Everything", count: equipment + supplies },
    { key: "equipment", label: "Equipment", count: equipment },
    { key: "supplies", label: "Supplies", count: supplies },
  ] as const;
  return (
    <nav aria-label="What to show" data-testid="register-parts" className="inline-flex max-w-full self-start overflow-x-auto rounded-lg border border-border bg-card p-1">
      {parts.map((part) => (
        <Link
          key={part.key}
          href={`/assets?register=${encodeURIComponent(registerId)}${part.key === "all" ? "" : `&part=${part.key}`}`}
          aria-current={part.key === current ? "page" : undefined}
          className={cn("inline-flex min-h-9 items-center gap-2 whitespace-nowrap rounded-md px-3 text-sm font-medium", part.key === current ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted")}
        >
          {part.label}
          <span className="tabular-nums">{part.count}</span>
        </Link>
      ))}
    </nav>
  );
}

/** The register's supplies: what is left, and how it is given out. Each opens its item. */
export function RegisterSupplies({ items }: { items: RegisterSupply[] }) {
  return (
    <section aria-label="Supplies" className="rounded-xl border bg-card shadow-card" data-testid="register-supplies">
      <h2 className="border-b px-4 py-3 text-base font-semibold text-heading">Supplies</h2>
      <ul className="divide-y">
        {items.map((item) => (
          <li key={item.id}>
            <Link href={`/assets/inventory?item=${item.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/50">
              <span className="min-w-0 flex-1 basis-44">
                <span className="block font-medium break-words text-heading">{item.name}</span>
                <span className="block text-xs text-muted-foreground">{item.categoryPath}</span>
              </span>
              <span className="min-w-28 text-sm">
                <span className="block font-medium tabular-nums">{item.available > 0 ? `${quantityLabel(item.available, item.unit)} left` : "None left"}</span>
                <span className="block text-xs text-muted-foreground">{item.style === "SELF_SERVE" ? "Staff take it, you count" : "Record who gets it"}</span>
              </span>
              <span className="sm:w-32 sm:text-right">
                <StockStatusBadge status={item.stock} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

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
