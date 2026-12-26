import { WhoDidWhat } from "@/src/components/app/who-did-what";
import type { GratuityApproval } from "@/src/modules/payroll/data/get-gratuity-approvals";

/** Who approved a gratuity, and who undid an approval, when and why. */
export function GratuityApprovals({ approvals, stacked = false }: { approvals: readonly GratuityApproval[]; stacked?: boolean }) {
  if (approvals.length === 0) return null;
  return (
    <div className="space-y-1.5" data-testid="gratuity-approvals">
      {approvals.map((approval, index) => (
        <div key={index} className="space-y-0.5">
          <WhoDidWhat steps={approval.steps} stacked={stacked} />
          {approval.reason ? <p className="text-xs break-words text-muted-foreground">Reason: {approval.reason}</p> : null}
        </div>
      ))}
    </div>
  );
}
