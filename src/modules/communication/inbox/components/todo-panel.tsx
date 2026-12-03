import Link from "next/link";
import { ChevronLeft, CircleCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/src/components/app/states/states";
import { InboxBadgeSync } from "@/src/modules/communication/inbox/components/inbox-client";
import { InboxDetail } from "@/src/modules/communication/inbox/components/inbox-detail";
import { InboxList, inboxHref } from "@/src/modules/communication/inbox/components/inbox-list";
import type { getInbox } from "@/src/modules/communication/inbox/data/get-inbox";
import {
  INBOX_TABS,
  INBOX_TYPE_LABEL,
  type InboxItemType,
  parseInboxTab,
  parseInboxType,
  sortInboxItems,
} from "@/src/modules/communication/inbox/lib/inbox-types";

/**
 * Notifications → To do (what used to be the Inbox page): everything
 * waiting on you, with its views, type filter, the detail pane and the
 * Approve / Reject / Return actions. Approvals still run their usual checks.
 */
export function TodoPanel({
  inbox,
  params,
}: {
  inbox: Awaited<ReturnType<typeof getInbox>>;
  params: { tab?: string; type?: string; item?: string };
}) {
  const tab = parseInboxTab(params.tab);
  const type = parseInboxType(params.type);

  const inTab = inbox.items.filter((i) => i.tab === tab);
  const typesInTab = [...new Set(inTab.map((i) => i.type))];
  const visible = sortInboxItems(type ? inTab.filter((i) => i.type === type) : inTab, tab);
  // After acting, the item moves tab; keep showing it so the result is visible.
  const selected = params.item ? (inbox.items.find((i) => i.key === params.item) ?? null) : null;

  const tabNav = (
    <nav aria-label="To do views" className="flex flex-wrap items-center gap-2">
      {INBOX_TABS.map((t) => {
        const count = inbox.counts[t.id];
        const active = t.id === tab;
        return (
          <Button
            key={t.id}
            nativeButton={false}
            size="sm"
            variant={active ? "default" : "outline"}
            render={<Link href={inboxHref({ tab: t.id, type: null })} aria-current={active ? "page" : undefined} />}
          >
            {t.label}
            {t.id !== "done" || count > 0 ? (
              <Badge variant={active ? "secondary" : "outline"} data-testid={`inbox-count-${t.id}`}>
                {count}
              </Badge>
            ) : null}
          </Button>
        );
      })}
    </nav>
  );

  const typeFilter =
    typesInTab.length > 1 || type ? (
      <nav aria-label="Filter by type" className="flex flex-wrap gap-1.5 border-b border-border px-4 py-2.5">
        <TypeChip href={inboxHref({ tab, type: null })} active={!type} label="All types" />
        {(Object.keys(INBOX_TYPE_LABEL) as InboxItemType[])
          .filter((t) => typesInTab.includes(t) || t === type)
          .map((t) => (
            <TypeChip
              key={t}
              href={inboxHref({ tab, type: t })}
              active={type === t}
              label={`${INBOX_TYPE_LABEL[t]} · ${inTab.filter((i) => i.type === t).length}`}
            />
          ))}
      </nav>
    ) : null;

  const emptyCopy =
    tab === "todo"
      ? { title: "All caught up", description: "Nothing is waiting on you." }
      : tab === "waiting"
        ? { title: "Nothing waiting on others", description: "Requests you started or decided that are still with someone else show here." }
        : { title: "Nothing done yet", description: "What you approve, acknowledge or tick off shows here for 60 days." };

  return (
    <div className="flex flex-col gap-4" data-testid="todo-panel">
      <InboxBadgeSync unread={inbox.counts.unread} />
      {tabNav}

      <div
        className="grid min-h-[32rem] overflow-hidden rounded-2xl border border-border bg-card shadow-xs lg:grid-cols-[minmax(20rem,26rem)_1fr]"
        data-testid="inbox-split"
      >
        {/* List: always on desktop; on phones only when nothing is open. */}
        <div className={cn("min-w-0 border-border lg:border-r", selected && "hidden lg:block")}>
          {typeFilter}
          {visible.length === 0 ? (
            <div className="p-4">
              <EmptyState icon={CircleCheck} title={emptyCopy.title} description={emptyCopy.description} />
            </div>
          ) : (
            <InboxList items={visible} tab={tab} type={type} selectedKey={selected?.key ?? null} />
          )}
        </div>

        {/* Detail: on phones it replaces the list, with a way back. */}
        <div className={cn("min-w-0 bg-background/40 p-4 sm:p-6", !selected && "hidden lg:block")}>
          {selected ? (
            <>
              <Link
                href={inboxHref({ tab, type })}
                scroll={false}
                className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-primary lg:hidden"
              >
                <ChevronLeft className="size-4" aria-hidden />
                Back to To do
              </Link>
              <InboxDetail item={selected} />
            </>
          ) : (
            <div className="flex h-full items-center justify-center py-16">
              <EmptyState
                variant="dashed"
                title={visible.length > 0 ? "Choose an item" : "Nothing to open"}
                description={visible.length > 0 ? "Pick something from the list to see it here and act on it." : undefined}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TypeChip({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={cn(
        "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
        active ? "border-primary/40 bg-tint text-primary" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {label}
    </Link>
  );
}
