import { PageAlert } from "@/src/components/ui/page-alert";
import type { GratuityConfigWarning } from "@/src/modules/payroll/lib/gratuity-fallback-policy";

/** Settings warnings for gratuity tax configuration (no bands, no fallback). */
export function GratuityConfigWarnings({
  warnings,
  className,
}: {
  warnings: GratuityConfigWarning[];
  className?: string;
}) {
  if (warnings.length === 0) return null;
  return (
    <div className={className ?? "mb-4 space-y-2"}>
      {warnings.map((warning) => (
        <PageAlert
          key={`${warning.code}:${warning.message}`}
          severity="warning"
          title="Gratuity tax configuration"
        >
          {warning.message}
        </PageAlert>
      ))}
    </div>
  );
}
