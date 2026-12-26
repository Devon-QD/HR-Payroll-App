import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { Hash, Pencil } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import {
  DirectoryDesktopOnly,
  DirectoryListCard,
  DirectoryMobileList,
  HubAttentionStrip,
  HubEmptyState,
} from "@/src/components/layout/hub-ui";
import { activeStateBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDateTime } from "@/src/lib/format";
import { getNumberingSequences } from "@/src/modules/admin/data/get-numbering-sequences";
import { listOfficialSequences } from "@/src/modules/numbering/data/get-sequences";
import { getRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { previewNextReference } from "@/src/modules/admin/lib/numbering-sequence";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "Reference numbers",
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
          ? "border-warning/40 bg-warning/15 font-medium text-warning-ink"
          : "border-warning/40 bg-background/60 text-warning-ink hover:bg-warning/10",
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
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  if (!capabilities.can("administration.view")) notFound();
  const params = await searchParams;
  const filter = parseFilter(params.filter);
  const [sequences, viewer] = await Promise.all([getNumberingSequences(), getRegistryViewer()]);
  // The Registry's own numbers, for the people who can change them.
  const registry = viewer?.settings.enabled && viewer.canManageNumbering ? viewer : null;
  const officialSequences = registry
    ? await listOfficialSequences(registry.organizationId, registry.timeZone)
    : [];

  const inactiveSequences = sequences.filter((sequence) => !sequence.isActive);
  const filteredSequences =
    filter === "inactive" ? inactiveSequences : sequences;

  return (
    <SettingsSectionChrome
        title="Reference numbers"
        description="How every automatic number looks, when it restarts, and the next one to be given out."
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
    >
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
              className="text-[0.9375rem] font-semibold text-heading"
            >
              Record numbers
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
                <table className="phone-cards w-full min-w-[720px] text-left text-sm">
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
                          <td data-label="Next preview" className="px-3 py-3 font-mono text-sm font-medium">
                            {preview}
                          </td>
                          <td data-label="Last issued" className="px-3 py-3 font-mono tabular-nums text-muted-foreground">
                            {sequence.currentNumber}
                          </td>
                          <td data-label="Reset" className="px-3 py-3">
                            <p className="text-sm">
                              {label(sequence.resetFrequency)}
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {sequence.lastResetAt
                                ? formatDisplayDateTime(sequence.lastResetAt)
                                : "Never"}
                            </p>
                          </td>
                          <td data-label="Status" className="px-3 py-3">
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

      {registry ? (
        <section aria-labelledby="official-heading" className="space-y-4" data-testid="official-sequences">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="official-heading" className="text-[0.9375rem] font-semibold text-heading">
                Official reference numbers
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Letters, memos and other papers numbered by the Registry.
              </p>
            </div>
            <Button
              variant="outline"
              nativeButton={false}
              render={<Link href="/settings/registry/sequences" />}
            >
              Change these
            </Button>
          </div>
          {officialSequences.length === 0 ? (
            <p className="text-sm text-muted-foreground">None set up yet.</p>
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {officialSequences.map((sequence) => (
                <li key={sequence.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <span>
                    <Link
                      href={`/settings/registry/sequences/${sequence.id}`}
                      className="font-medium text-heading hover:underline"
                    >
                      {sequence.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {sequence.types.join(", ") || "Not used by any type"}
                    </span>
                  </span>
                  <span className="font-mono text-xs">
                    {sequence.next ? `Next: ${sequence.next}` : "Not published"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </SettingsSectionChrome>
  );
}
