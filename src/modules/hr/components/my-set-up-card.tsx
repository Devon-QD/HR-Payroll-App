import Link from "next/link";
import { CircleAlert, CircleCheck, ClipboardList } from "lucide-react";

import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import type { MySetUp } from "@/src/modules/hr/data/get-my-set-up";

/** On Me, while someone is joining: their own part only. */
export function MySetUpCard({ data }: { data: MySetUp }) {
  const left = data.items.filter((item) => !item.done).length;
  return (
    <CalmCard icon={ClipboardList} title="Needed from you" meta={<span className="text-sm text-muted-foreground">{left} left</span>}>
      {data.startDate ? <p className="mb-2 text-sm text-muted-foreground">Start date: {formatDisplayDate(data.startDate)}</p> : null}
      <ul className="divide-y divide-border" data-testid="my-set-up">
        {data.items.map((item) => (
          <li key={item.id} className="flex items-start gap-3 py-2.5 text-sm">
            {item.done ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-label="Done" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning-ink" aria-label="To do" />}
            <div className="min-w-0 flex-1">
              <p className="font-medium">{item.label}</p>
              {item.detail ? <p className="text-muted-foreground">{item.detail}</p> : null}
            </div>
            {item.link ? <Link href={item.link.href} className="shrink-0 font-medium text-primary underline-offset-2 hover:underline">{item.link.label}</Link> : null}
          </li>
        ))}
      </ul>
    </CalmCard>
  );
}
