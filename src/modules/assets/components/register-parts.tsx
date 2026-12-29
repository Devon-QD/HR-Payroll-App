import "@/components/ui/nx-icon-badge.css";
import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { RegisterIcon } from "@/src/modules/assets/lib/register-icon";

export type RegisterLine = { id: string; code: string | null; name: string; equipment: number; supplies: number };

/** Overview: the registers this person may open, and what each holds. */
export function RegisterList({ registers }: { registers: RegisterLine[] }) {
  if (registers.length === 0) return null;
  return (
    <section aria-label="Registers" className="rounded-xl border bg-card shadow-card" data-testid="overview-registers">
      <h2 className="flex min-h-13 items-center border-b px-4 py-2 text-base font-semibold text-heading">Registers</h2>
      <ul className="divide-y">
        {registers.map((register) => (
          <li key={register.id} className="flex items-center gap-3 px-4 py-3">
            <span className="nx-icon-badge size-9 shrink-0" data-tone="default" aria-hidden>
              <RegisterIcon code={register.code} className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium break-words text-heading">{register.name}</span>
              <span className="block text-sm text-muted-foreground">
                {[register.equipment ? `${register.equipment} equipment` : null, register.supplies ? `${register.supplies} ${register.supplies === 1 ? "supply" : "supplies"}` : null].filter(Boolean).join(", ") || "Nothing in it yet"}
              </span>
            </span>
            <Button size="sm" variant="outline" className="max-md:h-10" nativeButton={false} aria-label={`Open ${register.name}`} render={<Link href={`/assets?register=${encodeURIComponent(register.id)}`} />}>
              Open
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
