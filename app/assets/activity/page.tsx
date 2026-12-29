import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download, History } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Link from "@/src/components/app/link";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { PhonePageMenu } from "@/src/components/layout/phone-page-menu";
import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import { formatDisplayDate } from "@/src/lib/format";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { ResourceHistory } from "@/src/modules/assets/components/resource-history";
import { getActivity } from "@/src/modules/assets/data/get-activity";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { MovementButtons } from "@/src/modules/inventory/components/movement-buttons";
import { MovementsView } from "@/src/modules/inventory/components/movements-view";
import type { MovementFilters } from "@/src/modules/inventory/data/get-movements";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";

export const metadata: Metadata = { title: "Activity" };
export const dynamic = "force-dynamic";

/** Everything that happened, in one list; and each stock movement with its number and note. */
export default async function ActivityPage({ searchParams }: { searchParams: Promise<MovementFilters & { view?: string }> }) {
  const [asked, stock, params] = await Promise.all([getAssetAccess(), getStockAccess(), searchParams]);
  const access = asked?.can("view") ? asked : null;
  const organizationId = access?.organizationId ?? stock?.organizationId;
  if (!organizationId) notFound();
  const supplies = stock !== null && params.view === "supplies";
  const activity = supplies ? null : await getActivity(organizationId, access, stock, params);
  const mayExport = (!access || access.can("export")) && (!stock || stock.can("inventory.export"));

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PhonePageMenu />
      <PageHeader title="Activity" description={supplies ? "Every delivery, issue, move and return of supplies. Each has its own note to print." : "Everything that happened to equipment and supplies, newest first."} icon={History} actions={supplies && stock ? <MovementButtons access={stock} kinds={["issue", "receive", "transfer", "return", "adjust"]} primary={null} /> : undefined} />
      {stock ? (
        <WorkspaceEntityTabs
          ariaLabel="Activity"
          tabs={[
            { id: "all", label: "Everything", href: "/assets/activity", current: !supplies },
            { id: "supplies", label: "Stock movements", href: "/assets/activity?view=supplies", current: supplies },
          ]}
        />
      ) : null}
      {supplies && stock ? <MovementsView access={stock} params={params} /> : null}
      {activity ? (
        <div className="grid gap-4">
          <form action="/assets/activity" role="search" className="flex flex-wrap items-end gap-2">
            <Input name="q" defaultValue={params.q ?? ""} aria-label="Search activity" placeholder="Person, item, place or what happened" className="h-10 min-w-0 flex-1 basis-64 sm:max-w-md" />
            <label className="grid gap-1 text-xs text-muted-foreground">
              From
              <Input type="date" name="from" defaultValue={activity.from} max={activity.to} className="h-10" />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              To
              <Input type="date" name="to" defaultValue={activity.to} className="h-10" />
            </label>
            <Button type="submit" variant="outline" className="h-10">Show</Button>
            {mayExport ? (
              <Button variant="outline" className="h-10 sm:ml-auto" nativeButton={false} render={<Link href={`/assets/activity/export?${new URLSearchParams({ from: activity.from, to: activity.to, ...(params.q ? { q: params.q } : {}), format: "xlsx" })}`} />}>
                <Download aria-hidden />
                Download Excel
              </Button>
            ) : null}
          </form>
          <ResourceHistory key={`${activity.from}${activity.to}${params.q ?? ""}`} events={activity.events} more={activity.more} first={50} empty={params.q ? "Nothing matches. Try fewer words or a longer period." : "Nothing happened in this period."} title={`${formatDisplayDate(activity.from)} to ${formatDisplayDate(activity.to)}`} />
        </div>
      ) : null}
    </PageShell>
  );
}
