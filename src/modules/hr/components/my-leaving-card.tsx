import { CircleAlert, CircleCheck, DoorOpen } from "lucide-react";

import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import type { MyLeaving } from "@/src/modules/hr/data/get-my-leaving";

/** On Me, once HR has chosen to show it. */
export function MyLeavingCard({ data }: { data: MyLeaving }) {
  const left = data.items.filter((item) => !item.done).length;
  return (
    <CalmCard icon={DoorOpen} title="Before you leave" meta={<span className="text-sm text-muted-foreground">{left === 0 ? "Nothing to bring back" : `${left} to bring back or settle`}</span>}>
      <p className="text-sm text-muted-foreground">
        {[data.lastWorkingDate ? `Your last working day is ${formatDisplayDate(data.lastWorkingDate)}.` : null, data.accessEndsOn ? `Your login works until the end of ${formatDisplayDate(data.accessEndsOn)}. Download any payslips you want to keep before then.` : null].filter(Boolean).join(" ")}
      </p>
      {data.items.length ? (
        <ul className="mt-2 divide-y divide-border" data-testid="my-leaving">
          {data.items.map((item) => (
            <li key={item.id} className="flex items-start gap-3 py-2.5 text-sm">
              {item.done ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-label="Done" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning-ink" aria-label="To do" />}
              <span className="min-w-0 flex-1"><span className="font-medium">{item.number}</span> {item.name}</span>
              <span className="text-muted-foreground">{item.note}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </CalmCard>
  );
}
