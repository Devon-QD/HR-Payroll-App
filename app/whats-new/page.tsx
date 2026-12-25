import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Sparkles } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { SETTINGS_ACCESS_PERMISSIONS } from "@/src/config/settings-nav.config";
import { appConfig } from "@/src/config/app.config";
import { loadReleaseNotes } from "@/src/lib/release-notes/load";
import {
  parseReleaseMarkdown,
  releaseTitle,
  userFacingSection,
  type Inline,
  type ReleaseListItem,
} from "@/src/lib/release-notes/parse";
import { ChangelogView } from "@/src/modules/admin/components/changelog-view";
import changelog from "@/src/modules/admin/data/changelog.generated.json";
import { changelogShown, visibleChangelog, type ChangelogEntry } from "@/src/modules/admin/lib/changelog";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "What's new",
};

export const dynamic = "force-dynamic";

function Text({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((part, index) =>
        part.code ? (
          <code key={index} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
            {part.text}
          </code>
        ) : part.bold ? (
          <strong key={index} className="font-semibold text-heading">
            {part.text}
          </strong>
        ) : part.italic ? (
          <em key={index}>{part.text}</em>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

function List({ items }: { items: ReleaseListItem[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 marker:text-muted-foreground">
      {items.map((item, index) => (
        <li key={index}>
          <Text parts={item.text} />
          {item.children.length ? (
            <div className="mt-1.5">
              <List items={item.children} />
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * What's new, from the account menu and Settings. People who can open
 * Settings see every version; everyone else sees the running version's notes.
 */
export default async function WhatsNewPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const capabilities = await getUserCapabilities();
  if (capabilities?.canAny(...SETTINGS_ACCESS_PERMISSIONS)) {
    const running = appConfig.version === "dev" ? null : appConfig.version;
    const entries = visibleChangelog(changelog as ChangelogEntry[], running);
    const shown = changelogShown((await searchParams).show, entries.length);
    return (
      <SettingsSectionChrome
        title="What's new"
        description="What changed in each version of the app, newest first. A version appears here once it is live."
        icon={Sparkles}
      >
        <ChangelogView
          entries={entries.slice(0, shown)}
          total={entries.length}
          currentVersion={running}
        />
      </SettingsSectionChrome>
    );
  }

  const notes = await loadReleaseNotes(appConfig.version);
  const blocks = notes ? parseReleaseMarkdown(userFacingSection(notes.markdown)) : [];
  const title = notes ? releaseTitle(notes.markdown) : null;

  return (
    <PageShell size="md">
      <PageHeader
        title="What's new"
        icon={Sparkles}
        description={
          notes
            ? `Version ${notes.version}${title ? ` · ${title}` : ""}`
            : "Release notes for this version aren't available."
        }
      />
      {blocks.length ? (
        <article
          className="space-y-4 rounded-xl border border-border bg-card p-5 text-sm leading-relaxed text-foreground sm:p-6"
          data-testid="whats-new-notes"
        >
          {blocks.map((block, index) =>
            block.kind === "heading" ? (
              block.level === 2 ? (
                <h2 key={index} className="pt-2 text-base font-semibold text-heading">
                  <Text parts={block.text} />
                </h2>
              ) : (
                <h3 key={index} className="pt-1 text-[0.9375rem] font-semibold text-heading">
                  <Text parts={block.text} />
                </h3>
              )
            ) : block.kind === "paragraph" ? (
              <p key={index}>
                <Text parts={block.text} />
              </p>
            ) : (
              <List key={index} items={block.items} />
            ),
          )}
        </article>
      ) : (
        <p className="text-sm text-muted-foreground">
          There are no notes to show for this version yet.
        </p>
      )}
    </PageShell>
  );
}
