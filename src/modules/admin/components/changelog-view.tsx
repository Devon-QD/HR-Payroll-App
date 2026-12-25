import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import {
  CHANGELOG_PAGE_SIZE,
  type ChangelogBlock,
  type ChangelogEntry,
  type ChangelogListItem,
} from "@/src/modules/admin/lib/changelog";

/** **bold** and `code` only; everything else stays plain text (no HTML). */
function Inline({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\([^)]*\)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = re.exec(text))) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    if (match[1] !== undefined) parts.push(<strong key={key++} className="font-semibold text-foreground">{match[1]}</strong>);
    else if (match[2] !== undefined) parts.push(<code key={key++} className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{match[2]}</code>);
    else parts.push(match[3]);
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

function List({ items, ordered }: { items: ChangelogListItem[]; ordered: boolean }) {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag className={ordered ? "list-decimal space-y-1 pl-5" : "list-disc space-y-1 pl-5 marker:text-muted-foreground"}>
      {items.map((item, index) => (
        <li key={index}>
          <Inline text={item.text} />
          {item.children.length ? (
            <div className="mt-1">
              <List items={item.children} ordered={false} />
            </div>
          ) : null}
        </li>
      ))}
    </Tag>
  );
}

function Block({ block }: { block: ChangelogBlock }) {
  switch (block.type) {
    case "subheading":
      return (
        <h4 className="pt-2 text-sm font-semibold text-foreground first:pt-0">
          <Inline text={block.text} />
        </h4>
      );
    case "paragraph":
      return (
        <p>
          <Inline text={block.text} />
        </p>
      );
    case "list":
      return <List items={block.items} ordered={block.ordered} />;
  }
}

/** `entries` are the ones to list; `total` is how many there are in all. */
export function ChangelogView({ entries, total, currentVersion }: { entries: ChangelogEntry[]; total: number; currentVersion: string | null }) {
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">No releases recorded yet.</p>;
  }
  const older = Math.min(CHANGELOG_PAGE_SIZE, total - entries.length);
  return (
    <>
      <ol className="space-y-6" data-testid="changelog">
      {entries.map((entry) => {
        const current = currentVersion !== null && entry.version === `v${currentVersion}`;
        return (
          <li key={entry.version} id={entry.version} className="scroll-mt-28" data-testid="changelog-entry">
            <CalmCard
              icon={Sparkles}
              title={
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-semibold">{entry.version}</span>
                  {entry.title ? <span className="font-normal text-muted-foreground">{entry.title}</span> : null}
                </span>
              }
              meta={
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  {current ? (
                    <span className="rounded-full bg-tint px-2 py-0.5 font-medium text-primary">Current version</span>
                  ) : null}
                  <time dateTime={entry.deployedOn}>Released {formatDisplayDate(entry.deployedOn)}</time>
                </span>
              }
            >
              <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
                {entry.sections.map((section) => (
                  <Fragment key={section.heading}>
                    {entry.sections.length > 1 ? (
                      <h3 className="text-sm font-semibold text-foreground">{section.heading}</h3>
                    ) : null}
                    {section.blocks.map((block, index) => (
                      <Block key={index} block={block} />
                    ))}
                  </Fragment>
                ))}
              </div>
            </CalmCard>
          </li>
        );
      })}
    </ol>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-sm text-muted-foreground">
        <span>
          Showing {entries.length} of {total} versions
        </span>
        {older > 0 ? (
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href={`/whats-new?show=${entries.length + older}`} scroll={false} prefetch={false} />}
          >
            Show {older} older {older === 1 ? "version" : "versions"}
          </Button>
        ) : null}
      </div>
    </>
  );
}
