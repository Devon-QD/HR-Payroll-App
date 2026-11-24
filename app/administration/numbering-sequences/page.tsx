import Link from "next/link";
import type { Metadata } from "next";
import { Hash, Pencil } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  DirectoryDesktopOnly,
  DirectoryListCard,
  DirectoryMobileList,
  HubAttentionStrip,
  HubEmptyState,
} from "@/src/components/layout/hub-ui";
import { activeStateBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDateTime } from "@/src/lib/format";
import { AdministrationNav } from "@/src/modules/admin/components/administration-nav";
import { getNumberingSequences } from "@/src/modules/admin/data/get-numbering-sequences";
import { previewNextReference } from "@/src/modules/admin/lib/numbering-sequence";

export const metadata: Metadata = {
  title: "Numbering Sequences",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  filter?: string;
}>;

type SequenceFilter = "inactive";

function parseFilter(value: string | undefined): SequenceFilter | null {
  return value === "inactive" ? "inactive" : null;
}

function sequencesHref(params: { filter?: SequenceFilter | null }): string {
  const query = new URLSearchParams();
  if (params.filter) {
    query.set("filter", params.filter);
  }
  const encoded = query.toString();
  return encoded
    ? `/administration/numbering-sequences?${encoded}`
    : "/administration/numbering-sequences";
}

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function AttentionChip({
  href,
  label: chipLabel,
  count,
  active = false,
}: {
  href: string;
  label: string;
  count: number;
  active?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors",
        active
          ? "border-warning/40 bg-warning/15 font-medium text-warning-foreground dark:text-warning"
          : "border-warning/40 bg-background/60 text-warning-foreground dark:text-warning hover:bg-warning/10",
      )}
    >
      <span>{chipLabel}</span>
      <span className="tabular-nums opacity-80">{count}</span>
    </Link>
  );
}

export default async function NumberingSequencesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const filter = parseFilter(params.filter);
  const sequences = await getNumberingSequences();

  const inactiveSequences = sequences.filter((sequence) => !sequence.isActive);
  const filteredSequences =
    filter === "inactive" ? inactiveSequences : sequences;

  return (
    <PageShell size="lg">
      <AdministrationNav />

      <PageHeader
        title="Numbering Sequences"
        description="Prefixes, counters, reset rules, and next-reference previews."
        backHref="/administration"
        backLabel="Administration"
        actions={
          <PageActionsEnd>
            <Button
              nativeButton={false}
              render={<Link href="/administration/numbering-sequences/edit" />}
            >
              <Pencil />
              Edit sequences
            </Button>
          </PageActionsEnd>
        }
      />

      {inactiveSequences.length > 0 ? (
        <HubAttentionStrip className="flex flex-wrap items-center gap-2">
          <span className="mr-1 font-medium">Needs attention</span>
          <AttentionChip
            href={sequencesHref({
              filter: filter === "inactive" ? null : "inactive",
            })}
            label="Inactive"
            count={inactiveSequences.length}
            active={filter === "inactive"}
          />
        </HubAttentionStrip>
      ) : null}

      {filter ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4 text-sm">
          <p className="text-muted-foreground">
            Showing inactive numbering sequences.
          </p>
          <Link
            href={sequencesHref({})}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            Clear filter
          </Link>
        </div>
      ) : null}

      <section aria-labelledby="sequences-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-2">
            <Hash className="size-4 text-muted-foreground" />
            <h2
              id="sequences-heading"
              className="text-sm font-semibold tracking-wide uppercase"
            >
              Reference sequences
            </h2>
            <span className="text-xs tabular-nums text-muted-foreground">
              {filteredSequences.length}
            </span>
          </div>
        </div>

        {filteredSequences.length === 0 ? (
          <HubEmptyState
            message={
              filter
                ? "No inactive numbering sequences."
                : "No numbering sequences are configured."
            }
          />
        ) : (
          <>
            <DirectoryMobileList>
              {filteredSequences.map((sequence) => {
                const preview = previewNextReference({
                  currentNumber: sequence.currentNumber,
                  minimumLength: sequence.minimumLength,
                  prefix: sequence.prefix,
                  suffix: sequence.suffix,
                });

                return (
                  <DirectoryListCard
                    key={sequence.id}
                    href="/administration/numbering-sequences/edit"
                    title={label(sequence.sequenceCode)}
                    subtitle={sequence.sequenceCode}
                    meta={[
                      `Next ${preview}`,
                      `Last ${sequence.currentNumber}`,
                      label(sequence.resetFrequency),
                      sequence.lastResetAt
                        ? `Reset ${formatDisplayDateTime(sequence.lastResetAt)}`
                        : "Never reset",
                    ].join(" · ")}
                    badges={
                      <Badge
                        variant={activeStateBadgeVariant(sequence.isActive)}
                      >
                        {sequence.isActive ? "Active" : "Inactive"}
                      </Badge>
                    }
                  />
                );
              })}
            </DirectoryMobileList>

            <DirectoryDesktopOnly>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-3 font-medium">Sequence</th>
                      <th className="px-3 py-3 font-medium">Next preview</th>
                      <th className="px-3 py-3 font-medium">Last issued</th>
                      <th className="px-3 py-3 font-medium">Reset</th>
                      <th className="px-3 py-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredSequences.map((sequence) => {
                      const preview = previewNextReference({
                        currentNumber: sequence.currentNumber,
                        minimumLength: sequence.minimumLength,
                        prefix: sequence.prefix,
                        suffix: sequence.suffix,
                      });

                      return (
                        <tr key={sequence.id} className="hover:bg-muted/30">
                          <td className="px-3 py-3">
                            <p className="font-medium">
                              {label(sequence.sequenceCode)}
                            </p>
                            <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                              {sequence.sequenceCode}
                            </p>
                          </td>
                          <td className="px-3 py-3 font-mono text-sm font-medium">
                            {preview}
                          </td>
                          <td className="px-3 py-3 font-mono tabular-nums text-muted-foreground">
                            {sequence.currentNumber}
                          </td>
                          <td className="px-3 py-3">
                            <p className="text-sm">
                              {label(sequence.resetFrequency)}
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {sequence.lastResetAt
                                ? formatDisplayDateTime(sequence.lastResetAt)
                                : "Never"}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <Badge
                              variant={activeStateBadgeVariant(
                                sequence.isActive,
                              )}
                            >
                              {sequence.isActive ? "Active" : "Inactive"}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </DirectoryDesktopOnly>
          </>
        )}
      </section>
    </PageShell>
  );
}
