import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CalmCard } from "@/src/components/record/detail";
import { AskForStockForm } from "@/src/modules/inventory/components/request-forms";
import { RequestsFrame } from "@/src/modules/inventory/components/requests-frame";
import { listRequestableItems, requireRequestViewer } from "@/src/modules/inventory/data/get-requests";

export const metadata: Metadata = { title: "Ask for stock" };
export const dynamic = "force-dynamic";

export default async function AskForStockPage({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  const [viewer, params] = await Promise.all([requireRequestViewer(), searchParams]);
  if (!viewer.canAsk) notFound();
  const { items, places } = await listRequestableItems(viewer.organizationId);
  return (
    <RequestsFrame viewer={viewer} title="Ask for stock" description="Choose what you need. It goes for approval, then it is held for you until it is given out.">
      <CalmCard title="Your request">
        {items.length === 0 ? <p className="text-sm text-muted-foreground">Nothing has been added to stock yet.</p> : <AskForStockForm items={items} places={places} initialItemId={params.item ?? null} />}
      </CalmCard>
    </RequestsFrame>
  );
}
