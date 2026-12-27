import { CalendarRange } from "lucide-react";

export function ContractLeaveEntitlementSection({
  children,
  description,
}: {
  children: React.ReactNode;
  description?: React.ReactNode;
}) {
  return (
    <section className="space-y-5">
      <div>
        <div className="mb-1 flex items-center gap-2">
          <CalendarRange className="size-4 text-muted-foreground" />
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            Leave entitlement
          </h2>
        </div>
        <p className="text-xs text-muted-foreground">
          The days for the whole contract come first. To give a year its own
          days, fill in that year below. Leave balances follow when you save.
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
          Shown in light grey on the years they apply to. Nothing is saved until
          you enter the days on that year.
        </p>
      </div>
      {children}
    </div>
  );
}