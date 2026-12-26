import Link from "next/link";
import { HandCoins } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CalmCard, DetailItem, DetailList } from "@/src/components/record/detail";
import type { FinalPayCardView } from "@/src/modules/payroll/data/get-final-pay";

/** On the leaving page: where final pay is and who has it. Never an amount. */
export function FinalPayCard({ view }: { view: FinalPayCardView }) {
  return (
    <CalmCard
      icon={HandCoins}
      title="Final pay"
      data-testid="final-pay-card"
      meta={view.canOpen ? <Button nativeButton={false} size="sm" render={<Link href={`/payroll/final-pay/${view.caseId}`} />}>Open final pay</Button> : null}
    >
      <p className="mb-3 text-sm text-muted-foreground">{view.sentence}</p>
      <DetailList>
        <DetailItem label="Where it is" value={view.where} />
        <DetailItem label="Goes out" value={view.month ? `With the ${view.month} pay run` : null} />
        <DetailItem label="With" value={view.withWho} />
      </DetailList>
      <p className="mt-3 text-xs text-muted-foreground">Amounts show only to people who can see pay.</p>
    </CalmCard>
  );
}
