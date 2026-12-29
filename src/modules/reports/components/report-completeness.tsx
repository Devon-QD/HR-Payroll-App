import Link from "@/src/components/app/link";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getMissingDetails } from "@/src/modules/assets/data/get-missing-details";
import { completenessText, type DetailKey } from "@/src/modules/assets/lib/must-have";

/** How complete the details behind a report are, with the way to fill in the rest. */
export async function ReportCompleteness({ details }: { details: DetailKey[] }) {
  const access = await getAssetAccess();
  if (!access?.can("report")) return null;
  const { completeness } = await getMissingDetails(access.organizationId, access.where("report"));
  const rows = completeness.filter((c) => details.includes(c.key));
  if (rows.length === 0) return null;
  const gaps = rows.filter((c) => c.recorded < c.needed);
  return (
    <div className="mb-6 rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-sm text-muted-foreground" data-testid="report-completeness">
      {rows.map((c) => (
        <p key={c.key}>{completenessText(c)}</p>
      ))}
      {gaps.length > 0 && access.can("edit") ? (
        <Link href={`/assets/setup/missing${gaps.length === 1 ? `?detail=${gaps[0]!.key}` : ""}`} className="inline-block py-1 font-medium text-primary underline-offset-4 hover:underline">
          Fill in the missing details
        </Link>
      ) : null}
    </div>
  );
}
