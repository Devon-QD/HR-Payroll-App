import { CalendarRange } from "lucide-react";

export function ContractLeaveEntitlementSection({
  children,
  description,
}: {
  children: React.ReactNode;
  description?: React.ReactNode;
}) {
  return (
    <section className="space-y-5 border-t border-border pt-8">
      <div>
        <div className="mb-1 flex items-center gap-2">
          <CalendarRange className="size-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold tracking-wide uppercase">
            Leave entitlement
          </h2>
        </div>
        <p className="text-xs text-muted-foreground">
          Contract-wide overrides apply when per-year cells are blank. Each
          anniversary year can set vacation, personal (a slice taken from
          vacation — not extra days), additional vacation, and sick. Filled
          year rows feed contract leave balances on save.
        </p>
        {description ? (
          <div className="mt-2 text-xs text-muted-foreground">{description}</div>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export function ContractLeaveMilestoneFields({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-3 border-t border-border pt-4">
      <div>
        <p className="text-sm font-medium">Suggestions (optional)</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Milestone values appear as placeholders on year rows only. Nothing is
          saved until you enter a figure on that year.
        </p>
      </div>
      {children}
    </div>
  );
}