import Link from "next/link";
import {
  ArrowRightLeft,
  BadgeCheck,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  CircleDollarSign,
  FileBadge,
  FileClock,
  Headset,
  Banknote,
  Landmark,
  Megaphone,
  Receipt,
  Signature,
  UserRoundCheck,
  UserRoundPen,
  UserPlus,
  Package,
  IdCard,
  HandCoins,
  Network,
  Workflow,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import { APP_TIME_ZONE } from "@/src/lib/today";
import { groupTodo, type InboxItem, type InboxItemType, type InboxTab } from "@/src/modules/communication/inbox/lib/inbox-types";

export const INBOX_TYPE_ICON: Record<InboxItemType, typeof CalendarCheck> = {
  leave: CalendarCheck,
  payrun: CircleDollarSign,
  ach: Landmark,
  contract: FileClock,
  probation: UserRoundCheck,
  document: FileBadge,
  announcement: Megaphone,
  desk: Headset,
  expense: Receipt,
  signature: Signature,
  appraisal: ClipboardCheck,
  requisition: ClipboardList,
  lifecycle: UserPlus,
  salary: Banknote,
  jobchange: ArrowRightLeft,
  structure: Network,
  workflow: Workflow,
  duty: UserRoundPen,
  change: IdCard,
  stock: Package,
  finalpay: HandCoins,
};

export function inboxHref(params: { tab: InboxTab; type: InboxItemType | null; item?: string | null }): string {
  const q = new URLSearchParams();
  if (params.tab !== "todo") q.set("tab", params.tab);
  if (params.type) q.set("type", params.type);
  if (params.item) q.set("item", params.item);
  const s = q.toString();
  return s ? `/notifications?${s}` : "/notifications";
}

/** "9:12", "Yesterday", "Fri", "12 Jan 2027" — on the business clock. */
export function whenLabel(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: APP_TIME_ZONE });
  const diff = Math.round((Date.parse(dayKey(now)) - Date.parse(dayKey(at))) / 86_400_000);
  if (diff === 0) return at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: APP_TIME_ZONE });
  if (diff === 1) return "Yesterday";
  if (diff > 1 && diff < 7) return at.toLocaleDateString("en-GB", { weekday: "short", timeZone: APP_TIME_ZONE });
  return formatDisplayDate(iso);
}

export function InboxList({
  items,
  tab,
  type,
  selectedKey,
}: {
  items: InboxItem[];
  tab: InboxTab;
  type: InboxItemType | null;
  selectedKey: string | null;
}) {
  const groups = tab === "todo" ? groupTodo(items) : [{ label: "", items }];
  return (
    <div data-testid="inbox-list">
      {groups.map((group) => (
        <section key={group.label} aria-label={group.label || "Items"}>
          {groups.length > 1 ? (
            <h3 className="px-4 pt-4 pb-1.5 text-xs font-semibold text-muted-foreground">
              {group.label} <span className="font-normal tabular-nums">{group.items.length}</span>
            </h3>
          ) : null}
          <Rows items={group.items} tab={tab} type={type} selectedKey={selectedKey} />
        </section>
      ))}
    </div>
  );
}

function Rows({ items, tab, type, selectedKey }: { items: InboxItem[]; tab: InboxTab; type: InboxItemType | null; selectedKey: string | null }) {
  return (
    <ul className="divide-y divide-border">
      {items.map((item) => {
        const Icon = INBOX_TYPE_ICON[item.type];
        const selected = item.key === selectedKey;
        return (
          <li key={item.key}>
            <Link
              href={inboxHref({ tab, type, item: item.key })}
              scroll={false}
              aria-current={selected ? "true" : undefined}
              data-item-key={item.key}
              className={cn(
                "flex gap-3 border-l-[3px] border-transparent px-4 py-3.5 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                selected && "border-primary bg-tint hover:bg-tint",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex size-8 shrink-0 items-center justify-center bg-muted text-muted-foreground",
                  item.personName ? "rounded-full" : "rounded-lg",
                  selected && "bg-card text-primary",
                )}
                aria-hidden
              >
                {item.personName ? <span className="text-xs font-semibold">{initials(item.personName)}</span> : <Icon className="size-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-2">
                  <span
                    className={cn(
                      "truncate text-sm text-foreground",
                      item.unread ? "font-semibold" : "font-medium",
                    )}
                  >
                    {item.unread ? <span className="sr-only">Unread: </span> : null}
                    {item.heading ?? item.title}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{whenLabel(item.at)}</span>
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">{item.subtitle}</span>
                {item.badge || item.unread ? (
                  <span className="mt-1.5 flex items-center gap-2">
                    {item.badge ? <Badge variant={item.badge.tone}>{item.badge.label}</Badge> : null}
                    {item.unread ? (
                      <span className="size-2 rounded-full bg-primary" aria-hidden title="Unread" />
                    ) : null}
                  </span>
                ) : null}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");
}

export function InboxDoneIcon() {
  return <BadgeCheck className="size-4" aria-hidden />;
}
